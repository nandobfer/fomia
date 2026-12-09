import { Types } from "mongoose"
import { deleteFile } from "@nandobfer/integracoes/storage-s3/server"
import { DomainError } from "@/lib/api/route"
import { recordAudit } from "@/lib/audit/record"
import { dbConnect } from "@/lib/db"
import { PantryItem, type IPantryItem } from "@/lib/db/models/PantryItem"
import { loggerFor } from "@/lib/logger"
import { EMPTY_NUTRITION, type PantryListFilters } from "../schemas"
import { escapeRegex, normalizeName, uniqueCategories } from "../normalize"
import type { PantryItemDto } from "../types"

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
        unidade: item.unidade,
        categorias: item.categorias ?? [],
        marca: item.marca ?? null,
        codigoBarras: item.codigoBarras ?? null,
        nutricional: { ...EMPTY_NUTRITION, ...(item.nutricional ?? {}) },
        nutricionalExtra: (item.nutricionalExtra ?? []).map(({ nome, valor, unidade }) => ({ nome, valor, unidade })),
        fotos: (item.fotos ?? []).map((foto) => foto.id),
        updatedAt: new Date(item.updatedAt ?? Date.now()).toISOString(),
    }
}

/** Filtro de busca e categorias (a busca é por trecho do nome, sem acento nem caixa, com o texto escapado). */
export function pantryListFilter(userId: string, filters: PantryListFilters): Record<string, unknown> {
    const busca = normalizeName(filters.busca)
    return {
        userId: new Types.ObjectId(userId),
        ...(busca ? { nomeNormalizado: { $regex: escapeRegex(busca) } } : {}),
        ...(filters.categorias.length ? { categorias: { $in: filters.categorias } } : {}),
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

export async function adjustPantryQuantity(userId: string, id: string, quantidade: number): Promise<PantryItemDto> {
    const _id = toObjectId(id)
    if (!_id) throw notFound()
    await dbConnect()
    const before = await PantryItem.findOne({ _id, userId: new Types.ObjectId(userId) }).lean<IPantryItem>()
    if (!before) throw notFound()
    const after = await PantryItem.findOneAndUpdate({ _id, userId: new Types.ObjectId(userId) }, { $set: { quantidade } }, { new: true }).lean<IPantryItem>()
    if (!after) throw notFound()
    await recordAudit({ userId, entidade: PANTRY_AUDIT_ENTITY, entidadeId: id, acao: "AJUSTAR_QUANTIDADE_DESPENSA", antes: { quantidade: before.quantidade, unidade: before.unidade }, depois: { quantidade, unidade: after.unidade } })
    return toPantryItemDto(after)
}

/** Apaga as fotos do Storage sem derrubar a operação (falha só vai para o log). */
export async function deleteStoredPhotos(userId: string, keys: readonly string[]): Promise<void> {
    const results = await Promise.allSettled(keys.map((key) => deleteFile(key)))
    const failed = results.filter((result) => result.status === "rejected").length
    if (failed) loggerFor({ userId }).warn({ failed, total: keys.length }, "[despensa] Fotos não apagadas do Storage")
}

export async function removePantryItem(userId: string, id: string): Promise<void> {
    const _id = toObjectId(id)
    if (!_id) throw notFound()
    await dbConnect()
    const removed = await PantryItem.findOneAndDelete({ _id, userId: new Types.ObjectId(userId) }).lean<IPantryItem>()
    if (!removed) throw notFound()
    await deleteStoredPhotos(
        userId,
        (removed.fotos ?? []).map((foto) => foto.key),
    )
    await recordAudit({ userId, entidade: PANTRY_AUDIT_ENTITY, entidadeId: id, acao: "REMOVER_ITEM_DESPENSA", antes: { quantidade: removed.quantidade, unidade: removed.unidade, fotos: removed.fotos?.length ?? 0 } })
}

/** Foto de um item da própria pessoa (404 para item ou foto de outra). */
export async function pantryItemPhoto(userId: string, itemId: string, fotoId: string): Promise<{ key: string; mediaType: string }> {
    const _id = toObjectId(itemId)
    if (!_id) throw notFound()
    await dbConnect()
    const item = await PantryItem.findOne({ _id, userId: new Types.ObjectId(userId) }, { fotos: 1 }).lean<Pick<IPantryItem, "fotos">>()
    const foto = item?.fotos?.find((row) => row.id === fotoId)
    if (!foto) throw new DomainError(404, "Foto não encontrada", "NOT_FOUND")
    return { key: foto.key, mediaType: foto.mediaType }
}
