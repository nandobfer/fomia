import { randomUUID } from "node:crypto"
import { Types } from "mongoose"
import { uploadFile } from "@nandobfer/integracoes/storage-s3/server"
import { DomainError } from "@/lib/api/route"
import { recordAudit } from "@/lib/audit/record"
import { dbConnect } from "@/lib/db"
import { PantryItem, type IPantryItem, type IPantryPhoto } from "@/lib/db/models/PantryItem"
import { withTransaction } from "@/lib/db/transaction"
import { PANTRY_ITEM_PHOTO_MIME_TYPES, PANTRY_MESSAGES } from "../constants"
import { EMPTY_NUTRITION, type AddPackagesInput, type AdjustQuantityInput, type PantryListFilters } from "../schemas"
import { escapeRegex, normalizeBarcode, normalizeName, uniqueCategories } from "../normalize"
import { addQuantity, isStorableQuantity } from "../units"
import type { PantryItemDto } from "../types"
import { itemPhotoKey, validatePhoto } from "./photo-keys"
import { flushPhotoDeletionQuietly, queuePhotoDeletion, releasePhotoReservation, reservePhotoKey } from "./storage-trash"

/**
 * Itens da Minha despensa (SOMENTE servidor). Toda consulta filtra pela dona (`userId`): item de outra pessoa (ou id
 * inválido) responde 404, nunca 403, para não revelar que existe.
 */

export const PANTRY_AUDIT_ENTITY = "ItemDespensa"

const notFound = () => new DomainError(404, "Item não encontrado", "NOT_FOUND")

export const toObjectId = (id: string) => (Types.ObjectId.isValid(id) ? new Types.ObjectId(id) : null)

export function toPantryItemDto(item: IPantryItem): PantryItemDto {
    return {
        id: String(item._id),
        nome: item.nome,
        quantidade: item.quantidade,
        embalagem: item.embalagem,
        conteudoValor: item.conteudoValor ?? null,
        conteudoUnidade: item.conteudoUnidade ?? null,
        categorias: item.categorias ?? [],
        marca: item.marca ?? null,
        codigoBarras: item.codigoBarras ?? null,
        nutricional: { ...EMPTY_NUTRITION, ...(item.nutricional ?? {}) },
        nutricionalExtra: (item.nutricionalExtra ?? []).map(({ nome, valor, unidade }) => ({ nome, valor, unidade })),
        fotos: (item.fotos ?? []).map((foto) => foto.id),
        versao: item.versao ?? 0,
        updatedAt: new Date(item.updatedAt ?? Date.now()).toISOString(),
    }
}

/** Embalagem do item para a auditoria (tipo e conteúdo de uma embalagem). */
const packagingOf = (item: IPantryItem) => ({ embalagem: item.embalagem, conteudoValor: item.conteudoValor ?? null, conteudoUnidade: item.conteudoUnidade ?? null })

/** Filtro de busca e categorias (a busca é por trecho do nome, sem acento nem caixa, com o texto escapado). */
export function pantryListFilter(userId: string, filters: PantryListFilters): Record<string, unknown> {
    const busca = normalizeName(filters.busca)
    const codigo = normalizeBarcode(filters.codigo)
    return {
        userId: new Types.ObjectId(userId),
        // Código de barras exato (escaneador): o índice único `{ userId, codigoBarras }` devolve no máximo um item.
        ...(codigo ? { codigoBarras: codigo } : {}),
        ...(busca ? { nomeNormalizado: { $regex: escapeRegex(busca) } } : {}),
        // Mesma chave das opções do filtro: "Grãos" acha também os itens gravados com "graos".
        ...(filters.categorias.length ? { categoriasNormalizadas: { $in: filters.categorias.map(normalizeName) } } : {}),
    }
}

/** Itens da pessoa em ordem alfabética. */
export async function listPantryItems(userId: string, filters: PantryListFilters): Promise<PantryItemDto[]> {
    await dbConnect()
    const items = await PantryItem.find(pantryListFilter(userId, filters)).sort({ nomeNormalizado: 1, _id: 1 }).lean<IPantryItem[]>()
    return items.map(toPantryItemDto)
}

/** Categorias já usadas pela pessoa (sugestões e filtro), em ordem alfabética. */
export async function listPantryCategories(userId: string): Promise<string[]> {
    await dbConnect()
    const values = (await PantryItem.distinct("categorias", { userId: new Types.ObjectId(userId) })) as string[]
    return uniqueCategories(values).sort((a, b) => a.localeCompare(b, "pt-BR"))
}

/** Todos os itens da pessoa (soma da conferência e o contexto do agente). */
export async function loadAllPantryItems(userId: string): Promise<IPantryItem[]> {
    await dbConnect()
    return PantryItem.find({ userId: new Types.ObjectId(userId) }).lean<IPantryItem[]>()
}

/**
 * Ajusta a quantidade de EMBALAGENS (`quantidadeEmbalagens`). O payload antigo (`{ quantidade }`, de uma aba aberta antes
 * da FOM-3, quando o número podia ser peso ou volume) é recusado com 409 e nada é gravado: 90 g nunca vira 90 unidades.
 */
export async function adjustPantryQuantity(userId: string, id: string, input: AdjustQuantityInput): Promise<PantryItemDto> {
    const quantidade = input.quantidadeEmbalagens
    if (quantidade === undefined || input.quantidade !== undefined) throw new DomainError(409, PANTRY_MESSAGES.outdatedClient, "PANTRY_CLIENT_OUTDATED")
    const _id = toObjectId(id)
    if (!_id) throw notFound()
    await dbConnect()
    const before = await PantryItem.findOne({ _id, userId: new Types.ObjectId(userId) }).lean<IPantryItem>()
    if (!before) throw notFound()
    const after = await PantryItem.findOneAndUpdate({ _id, userId: new Types.ObjectId(userId) }, { $set: { quantidade }, $inc: { versao: 1 } }, { new: true }).lean<IPantryItem>()
    if (!after) throw notFound()
    await recordAudit({ userId, entidade: PANTRY_AUDIT_ENTITY, entidadeId: id, acao: "AJUSTAR_QUANTIDADE_DESPENSA", antes: { quantidade: before.quantidade, ...packagingOf(before) }, depois: { quantidade, ...packagingOf(after) } })
    return toPantryItemDto(after)
}

const ADD_ATTEMPTS = 3

/**
 * Soma embalagens a um item salvo (escaneador). Lê o item da pessoa e grava `addQuantity(quantidade, embalagens)` só
 * sobre a `versao` lida (sobe a versão): um ajuste confirmado no meio faz a soma ser refeita sobre ele (até 3 vezes;
 * depois, 409 `PANTRY_CHANGED`), então nada é perdido. Item de outra pessoa, id inválido ou código que não é o do item:
 * 404. Soma não finita: 400 `QUANTITY_OVERFLOW`, sem gravar.
 */
export async function addPantryPackages(userId: string, id: string, input: AddPackagesInput): Promise<PantryItemDto> {
    const _id = toObjectId(id)
    if (!_id) throw notFound()
    await dbConnect()
    const owner = new Types.ObjectId(userId)
    for (let attempt = 1; attempt <= ADD_ATTEMPTS; attempt += 1) {
        const before = await PantryItem.findOne({ _id, userId: owner }).lean<IPantryItem>()
        if (!before || (before.codigoBarras ?? null) !== input.codigo) throw notFound()
        const quantidade = addQuantity(before.quantidade, input.embalagens)
        if (!isStorableQuantity(quantidade)) throw new DomainError(400, "A soma passa do maior valor aceito para a quantidade.", "QUANTITY_OVERFLOW")
        const versao = before.versao ? before.versao : { $in: [0, null] }
        const after = await PantryItem.findOneAndUpdate({ _id, userId: owner, versao }, { $set: { quantidade }, $inc: { versao: 1 } }, { new: true }).lean<IPantryItem>()
        if (!after) continue
        await recordAudit({
            userId,
            entidade: PANTRY_AUDIT_ENTITY,
            entidadeId: id,
            acao: "ADICIONAR_EMBALAGENS_DESPENSA",
            antes: { quantidade: before.quantidade, ...packagingOf(before) },
            depois: { quantidade, ...packagingOf(after), embalagensAdicionadas: input.embalagens, codigoEscaneado: input.codigo },
        })
        return toPantryItemDto(after)
    }
    throw new DomainError(409, "A despensa mudou enquanto salvava. Tente de novo.", "PANTRY_CHANGED")
}

/** Remove o item e registra as fotos para exclusão na mesma transação; depois tenta apagá-las do Storage. */
export async function removePantryItem(userId: string, id: string): Promise<void> {
    const _id = toObjectId(id)
    if (!_id) throw notFound()
    await dbConnect()
    const removed = await withTransaction(async (session) => {
        const row = await PantryItem.findOneAndDelete({ _id, userId: new Types.ObjectId(userId) }, { session }).lean<IPantryItem>()
        if (row) await queuePhotoDeletion(userId, (row.fotos ?? []).map((foto) => foto.key), session)
        return row
    })
    if (!removed) throw notFound()
    await flushPhotoDeletionQuietly((removed.fotos ?? []).map((foto) => foto.key))
    await recordAudit({ userId, entidade: PANTRY_AUDIT_ENTITY, entidadeId: id, acao: "REMOVER_ITEM_DESPENSA", antes: { quantidade: removed.quantidade, ...packagingOf(removed), fotos: removed.fotos?.length ?? 0 } })
}

/** Foto que não está (mais) no item: 404 com código próprio, para a tela não tratar como item removido. */
const photoNotFound = () => new DomainError(404, "Foto não encontrada", "PHOTO_NOT_FOUND")

/** Prazo da reserva da chave de uma foto do item enquanto ela sobe (depois disso, sem referência, a rotina apaga). */
export const ITEM_PHOTO_RESERVATION_MS = 60 * 60 * 1000

/**
 * Foto nova do item salvo (painel do item): entra NA FRENTE (`fotos[0]`, a capa) e as anteriores ficam guardadas. Só
 * formatos que o navegador mostra (`PANTRY_ITEM_PHOTO_MIME_TYPES`: uma capa HEIC viraria o ícone); sobe a `versao`,
 * então um salvamento da conferência que somava sobre a versão lida refaz o plano e não perde a foto.
 *
 * A chave é reservada na lixeira ANTES do upload (com o token `reserva` deste envio) e a reserva sai na mesma transação
 * que grava a foto no item, só se ainda for deste envio: se o banco falhar depois do upload, a chave continua registrada
 * (a rotina a apaga depois do prazo); se a rotina já reivindicou a reserva (upload além do prazo), a capa não é
 * gravada (409 `PHOTO_UPLOAD_EXPIRED`) — uma foto gravada nunca é apagada pela rotina. Item de outra pessoa ou
 * removido no meio do envio: 404 e a foto enviada é apagada na hora.
 */
export async function addPantryItemPhoto(userId: string, id: string, file: File, now = new Date()): Promise<PantryItemDto> {
    validatePhoto(file, PANTRY_ITEM_PHOTO_MIME_TYPES, PANTRY_MESSAGES.itemPhotoInvalidType)
    const _id = toObjectId(id)
    if (!_id) throw notFound()
    await dbConnect()
    const owner = new Types.ObjectId(userId)
    const before = await PantryItem.findOne({ _id, userId: owner }, { fotos: 1 }).lean<Pick<IPantryItem, "fotos">>()
    if (!before) throw notFound()
    const fotoId = randomUUID()
    const foto: IPantryPhoto = { id: fotoId, key: itemPhotoKey(userId, id, fotoId, file.type, randomUUID().slice(0, 8)), mediaType: file.type }
    const reserva = randomUUID()
    await reservePhotoKey(userId, foto.key, reserva, new Date(now.getTime() + ITEM_PHOTO_RESERVATION_MS))
    try {
        await uploadFile(foto.key, new Uint8Array(await file.arrayBuffer()), file.type)
    } catch (error) {
        await flushPhotoDeletionQuietly([foto.key])
        throw error
    }
    let after: IPantryItem
    try {
        after = await withTransaction(async (session) => {
            // A reserva ainda é deste envio? Se a limpeza a reivindicou (upload passou do prazo), o objeto vai ser apagado:
            // a capa não é gravada.
            if (!(await releasePhotoReservation(foto.key, reserva, session))) throw new DomainError(409, "A foto demorou demais para subir. Tente de novo.", "PHOTO_UPLOAD_EXPIRED")
            const row = await PantryItem.findOneAndUpdate({ _id, userId: owner }, { $push: { fotos: { $each: [foto], $position: 0 } }, $inc: { versao: 1 } }, { new: true, session }).lean<IPantryItem>()
            if (!row) throw notFound()
            return row
        })
    } catch (error) {
        // Item sumiu: a gravação foi recusada, apaga agora. Outra falha (resultado incerto): a reserva fica para a rotina.
        if (error instanceof DomainError && error.status === 404) await flushPhotoDeletionQuietly([foto.key])
        // Reserva perdida para a rotina: ela pode ter apagado a chave ANTES de o upload criar o objeto (e já tirou a
        // linha). Registra de novo para exclusão e tenta agora; o que falhar fica para a próxima rodada.
        if (error instanceof DomainError && error.code === "PHOTO_UPLOAD_EXPIRED") {
            await queuePhotoDeletion(userId, [foto.key])
            await flushPhotoDeletionQuietly([foto.key])
        }
        throw error
    }
    await recordAudit({ userId, entidade: PANTRY_AUDIT_ENTITY, entidadeId: id, acao: "ADICIONAR_FOTO_DESPENSA", antes: { fotos: before.fotos?.length ?? 0 }, depois: { fotos: after.fotos?.length ?? 0 } })
    return toPantryItemDto(after)
}

/** Remove uma foto do item e registra a chave para exclusão na mesma transação; a próxima foto vira a capa. */
export async function removePantryItemPhoto(userId: string, id: string, fotoId: string): Promise<PantryItemDto> {
    const _id = toObjectId(id)
    if (!_id) throw notFound()
    await dbConnect()
    const owner = new Types.ObjectId(userId)
    const result = await withTransaction(async (session) => {
        const before = await PantryItem.findOne({ _id, userId: owner }, null, { session }).lean<IPantryItem>()
        if (!before) throw notFound()
        const foto = before.fotos?.find((row) => row.id === fotoId)
        if (!foto) throw photoNotFound()
        const after = await PantryItem.findOneAndUpdate({ _id, userId: owner }, { $pull: { fotos: { id: fotoId } }, $inc: { versao: 1 } }, { new: true, session }).lean<IPantryItem>()
        if (!after) throw notFound()
        await queuePhotoDeletion(userId, [foto.key], session)
        return { before, after, key: foto.key }
    })
    await flushPhotoDeletionQuietly([result.key])
    await recordAudit({ userId, entidade: PANTRY_AUDIT_ENTITY, entidadeId: id, acao: "REMOVER_FOTO_DESPENSA", antes: { fotos: result.before.fotos?.length ?? 0 }, depois: { fotos: result.after.fotos?.length ?? 0 } })
    return toPantryItemDto(result.after)
}

/** Foto de um item da própria pessoa (404 para item ou foto de outra). */
export async function pantryItemPhoto(userId: string, itemId: string, fotoId: string): Promise<{ key: string; mediaType: string }> {
    const _id = toObjectId(itemId)
    if (!_id) throw notFound()
    await dbConnect()
    const item = await PantryItem.findOne({ _id, userId: new Types.ObjectId(userId) }, { fotos: 1 }).lean<Pick<IPantryItem, "fotos">>()
    const foto = item?.fotos?.find((row) => row.id === fotoId)
    if (!foto) throw photoNotFound()
    return { key: foto.key, mediaType: foto.mediaType }
}
