import { randomUUID } from "node:crypto"
import { Types } from "mongoose"
import { copyFile, uploadFile } from "@nandobfer/integracoes/storage-s3/server"
import { DomainError } from "@/lib/api/route"
import { runAfterResponse } from "@/lib/after-response"
import { recordAudit } from "@/lib/audit/record"
import { dbConnect } from "@/lib/db"
import { PantryItem, type IPantryItem, type IPantryPhoto } from "@/lib/db/models/PantryItem"
import { PantrySubmission, type IPantrySubmission, type IPantrySubmissionPhoto } from "@/lib/db/models/PantrySubmission"
import { loggerFor } from "@/lib/logger"
import { publishUserEvent } from "@/lib/pusher/channels"
import { PANTRY_MESSAGES, PANTRY_PHOTO_EXTENSIONS, PANTRY_PHOTO_MAX_BYTES, PANTRY_PHOTO_MIME_TYPES, PANTRY_SUBMISSION_EVENT, type PantryPhotoKind } from "../constants"
import { planMerge, type MergeableItem } from "../merge"
import { normalizeBarcode, normalizeName } from "../normalize"
import { EMPTY_NUTRITION, reviewItemSchema, type ReviewItem } from "../schemas"
import type { PantrySaveResultDto, PantrySubmissionDto } from "../types"
import { loadPantryAgentSettings, pantryAgentAvailability } from "./agent-settings"
import { PANTRY_AUDIT_ENTITY, deleteStoredPhotos, loadAllPantryItems } from "./items"
import { readPantrySubmission } from "./reader"
import { reconcileStalePantrySubmissions } from "./reconcile"

/**
 * Envio à IA da Minha despensa (SOMENTE servidor): um envio aberto por pessoa, fotos uma por requisição no Storage,
 * leitura fora do ciclo HTTP (`runAfterResponse`) com aviso em `private-user-{id}`, conferência, salvar com as regras
 * de soma e cancelar. As fotos nunca vão para o banco nem para os logs: aqui só as chaves.
 */

const oid = (id: string) => new Types.ObjectId(id)
const conflict = (message: string, code: string) => new DomainError(409, message, code)

export function toSubmissionDto(doc: IPantrySubmission): PantrySubmissionDto {
    const propostas = (doc.propostas ?? []).flatMap((raw) => {
        const parsed = reviewItemSchema.safeParse(raw)
        return parsed.success ? [parsed.data] : []
    })
    return {
        id: String(doc._id),
        status: doc.status,
        texto: doc.texto ?? "",
        fotos: (doc.fotos ?? []).map(({ id, tipo, nome, mediaType }) => ({ id, tipo, nome, mediaType })),
        propostas,
        semItens: Boolean(doc.semItens),
        erro: doc.erro ?? null,
    }
}

async function findOpen(userId: string): Promise<IPantrySubmission | null> {
    return PantrySubmission.findOne({ userId: oid(userId) }).lean<IPantrySubmission>()
}

/** Envio aberto da pessoa (`null` sem envio). Leitura parada há mais de 15 min vira erro aqui. */
export async function getOpenSubmission(userId: string, now = new Date()): Promise<PantrySubmissionDto | null> {
    await dbConnect()
    await reconcileStalePantrySubmissions(now, userId)
    const doc = await findOpen(userId)
    return doc ? toSubmissionDto(doc) : null
}

/** Envio aberto, criado como rascunho quando não existe (índice único por pessoa: corrida vira o mesmo envio). */
async function ensureOpen(userId: string): Promise<IPantrySubmission> {
    const doc = await PantrySubmission.findOneAndUpdate(
        { userId: oid(userId) },
        { $setOnInsert: { userId: oid(userId), status: "rascunho", texto: "", fotos: [], propostas: [], semItens: false, erro: null, processandoDesde: null } },
        { upsert: true, new: true },
    ).lean<IPantrySubmission>()
    if (!doc) throw new Error("Envio não criado")
    return doc
}

const EDITABLE = ["rascunho", "erro"] as const
const assertEditable = (doc: IPantrySubmission) => {
    if (doc.status === "processando") throw conflict("Aguarde a leitura do envio terminar.", "SUBMISSION_PROCESSING")
    if (doc.status === "conferencia") throw conflict("Salve ou cancele a conferência antes de mudar o envio.", "SUBMISSION_IN_REVIEW")
}

export function validatePhoto(file: { type: string; size: number }): void {
    if (!(PANTRY_PHOTO_MIME_TYPES as readonly string[]).includes(file.type)) throw new DomainError(400, PANTRY_MESSAGES.photoInvalidType, "PHOTO_INVALID_TYPE")
    if (file.size <= 0 || file.size > PANTRY_PHOTO_MAX_BYTES) throw new DomainError(400, PANTRY_MESSAGES.photoTooLarge, "PHOTO_TOO_LARGE")
}

export const submissionPhotoKey = (userId: string, submissionId: string, photoId: string, mediaType: string) =>
    `despensa/${userId}/envios/${submissionId}/${photoId}.${PANTRY_PHOTO_EXTENSIONS[mediaType as keyof typeof PANTRY_PHOTO_EXTENSIONS] ?? "jpg"}`
export const itemPhotoKey = (userId: string, itemId: string, photoId: string, mediaType: string) =>
    `despensa/${userId}/itens/${itemId}/${photoId}.${PANTRY_PHOTO_EXTENSIONS[mediaType as keyof typeof PANTRY_PHOTO_EXTENSIONS] ?? "jpg"}`

export async function addSubmissionPhoto(userId: string, file: File, tipo: PantryPhotoKind): Promise<PantrySubmissionDto> {
    validatePhoto(file)
    await dbConnect()
    const doc = await ensureOpen(userId)
    assertEditable(doc)
    const id = randomUUID()
    const photo: IPantrySubmissionPhoto = { id, key: submissionPhotoKey(userId, String(doc._id), id, file.type), tipo, mediaType: file.type, nome: file.name.slice(0, 120) }
    await uploadFile(photo.key, new Uint8Array(await file.arrayBuffer()), file.type)
    const updated = await PantrySubmission.findOneAndUpdate({ _id: doc._id, userId: oid(userId), status: { $in: EDITABLE } }, { $push: { fotos: photo }, $set: { semItens: false } }, { new: true }).lean<IPantrySubmission>()
    if (!updated) {
        await deleteStoredPhotos(userId, [photo.key])
        throw conflict("O envio mudou enquanto a foto subia. Tente de novo.", "SUBMISSION_CHANGED")
    }
    return toSubmissionDto(updated)
}

export async function removeSubmissionPhoto(userId: string, photoId: string): Promise<PantrySubmissionDto> {
    await dbConnect()
    const doc = await findOpen(userId)
    const photo = doc?.fotos.find((row) => row.id === photoId)
    if (!doc || !photo) throw new DomainError(404, "Foto não encontrada", "NOT_FOUND")
    assertEditable(doc)
    const updated = await PantrySubmission.findOneAndUpdate({ _id: doc._id, userId: oid(userId), status: { $in: EDITABLE } }, { $pull: { fotos: { id: photoId } } }, { new: true }).lean<IPantrySubmission>()
    if (!updated) throw conflict("O envio mudou. Recarregue a página.", "SUBMISSION_CHANGED")
    await deleteStoredPhotos(userId, [photo.key])
    return toSubmissionDto(updated)
}

/** Foto do envio da própria pessoa (404 para outra). */
export async function submissionPhoto(userId: string, photoId: string): Promise<{ key: string; mediaType: string }> {
    await dbConnect()
    const doc = await findOpen(userId)
    const photo = doc?.fotos.find((row) => row.id === photoId)
    if (!photo) throw new DomainError(404, "Foto não encontrada", "NOT_FOUND")
    return { key: photo.key, mediaType: photo.mediaType }
}

async function notify(userId: string, id: string, status: string): Promise<void> {
    try {
        await publishUserEvent(userId, PANTRY_SUBMISSION_EVENT, { id, status })
    } catch (error) {
        loggerFor({ userId }).warn({ err: error instanceof Error ? error.message : String(error) }, "[despensa] Aviso em tempo real não enviado")
    }
}

/**
 * Pede a leitura: grava o texto, marca `processando` e devolve na hora (a rota responde 202). A leitura roda depois
 * da resposta. Sem agente configurado: 409 com a mensagem da tela.
 */
export async function startSubmissionReading(userId: string, texto: string, now = new Date()): Promise<PantrySubmissionDto> {
    await dbConnect()
    const { settings } = await loadPantryAgentSettings()
    const availability = await pantryAgentAvailability(settings)
    if (!availability.available) throw conflict(PANTRY_MESSAGES.agentUnavailable, "PANTRY_AGENT_UNAVAILABLE")
    await reconcileStalePantrySubmissions(now, userId)
    const doc = await ensureOpen(userId)
    assertEditable(doc)
    if (!texto.trim() && doc.fotos.length === 0) throw new DomainError(400, PANTRY_MESSAGES.emptySubmission, "SUBMISSION_EMPTY")
    const updated = await PantrySubmission.findOneAndUpdate(
        { _id: doc._id, userId: oid(userId), status: { $in: EDITABLE } },
        { $set: { status: "processando", texto, semItens: false, erro: null, propostas: [], processandoDesde: now } },
        { new: true },
    ).lean<IPantrySubmission>()
    if (!updated) throw conflict("O envio mudou. Recarregue a página.", "SUBMISSION_CHANGED")
    const id = String(updated._id)
    runAfterResponse("despensa-ler-envio", () => processSubmission(userId, id))
    return toSubmissionDto(updated)
}

/** Leitura em segundo plano. Só grava se o envio ainda estiver em `processando` (cancelado no meio = descartado). */
export async function processSubmission(userId: string, submissionId: string): Promise<void> {
    await dbConnect()
    const doc = await PantrySubmission.findOne({ _id: oid(submissionId), userId: oid(userId), status: "processando" }).lean<IPantrySubmission>()
    if (!doc) return
    const [{ settings }, despensa] = await Promise.all([loadPantryAgentSettings(), loadAllPantryItems(userId)])
    const result = await readPantrySubmission({
        userId,
        submissionId,
        texto: doc.texto,
        fotos: doc.fotos,
        despensa: despensa.map((item) => ({ nome: item.nome, categorias: item.categorias ?? [], updatedAt: new Date(item.updatedAt ?? 0) })),
        settings,
    })
    const set =
        result.kind === "itens"
            ? { status: "conferencia", propostas: result.itens, semItens: false, erro: null, processandoDesde: null }
            : result.kind === "vazio"
              ? { status: "rascunho", propostas: [], semItens: true, erro: null, processandoDesde: null }
              : { status: "erro", propostas: [], semItens: false, erro: PANTRY_MESSAGES.readFailed, processandoDesde: null }
    const updated = await PantrySubmission.updateOne({ _id: doc._id, userId: oid(userId), status: "processando" }, { $set: set })
    if (updated.modifiedCount) await notify(userId, submissionId, set.status)
}

/** Cancela o envio (rascunho, erro ou conferência): apaga as fotos e não grava nada. */
export async function cancelSubmission(userId: string): Promise<void> {
    await dbConnect()
    const doc = await PantrySubmission.findOneAndDelete({ userId: oid(userId) }).lean<IPantrySubmission>()
    if (!doc) return
    await deleteStoredPhotos(
        userId,
        doc.fotos.map((foto) => foto.key),
    )
}

type MergePhoto = IPantryPhoto & { origem: "item" | "envio" }

function existingToMergeable(item: IPantryItem): MergeableItem<MergePhoto> & { id: string } {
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
        fotos: (item.fotos ?? []).map((foto) => ({ id: foto.id, key: foto.key, mediaType: foto.mediaType, origem: "item" as const })),
    }
}

function reviewToMergeable(item: ReviewItem, photos: ReadonlyMap<string, IPantrySubmissionPhoto>): MergeableItem<MergePhoto> {
    return {
        nome: item.nome.trim(),
        quantidade: item.quantidade,
        unidade: item.unidade,
        categorias: item.categorias,
        marca: item.marca,
        codigoBarras: normalizeBarcode(item.codigoBarras),
        nutricional: item.nutricional,
        nutricionalExtra: item.nutricionalExtra,
        fotos: [...new Set(item.fotos)].flatMap((id) => {
            const photo = photos.get(id)
            return photo ? [{ id: photo.id, key: photo.key, mediaType: photo.mediaType, origem: "envio" as const }] : []
        }),
    }
}

/** Copia as fotos que vieram do envio para a pasta do item; devolve a lista final só com chaves de item. */
async function settlePhotos(userId: string, itemId: string, fotos: readonly MergePhoto[]): Promise<IPantryPhoto[]> {
    const out: IPantryPhoto[] = []
    for (const foto of fotos) {
        if (foto.origem === "item") {
            out.push({ id: foto.id, key: foto.key, mediaType: foto.mediaType })
            continue
        }
        const key = itemPhotoKey(userId, itemId, foto.id, foto.mediaType)
        await copyFile(foto.key, key)
        out.push({ id: foto.id, key, mediaType: foto.mediaType })
    }
    return out
}

const persistable = (dados: MergeableItem<MergePhoto>, fotos: IPantryPhoto[]) => ({
    nome: dados.nome,
    nomeNormalizado: normalizeName(dados.nome),
    quantidade: dados.quantidade,
    unidade: dados.unidade,
    categorias: dados.categorias,
    marca: dados.marca,
    codigoBarras: normalizeBarcode(dados.codigoBarras),
    nutricional: dados.nutricional,
    nutricionalExtra: dados.nutricionalExtra,
    fotos,
})

/**
 * Salva a conferência: soma pelas regras (`planMerge`), cria os itens novos, passa as fotos usadas para a pasta do item
 * e apaga o envio com todas as fotos dele (nota e as não usadas). Só a conferência aberta da pessoa.
 */
export async function saveSubmissionReview(userId: string, itens: readonly ReviewItem[]): Promise<PantrySaveResultDto> {
    await dbConnect()
    const doc = await findOpen(userId)
    if (!doc || doc.status !== "conferencia") throw conflict("Não há conferência aberta para salvar.", "SUBMISSION_NOT_IN_REVIEW")
    const photos = new Map(doc.fotos.filter((foto) => foto.tipo === "embalagem").map((foto) => [foto.id, foto]))
    // Trava a conferência (salvar duas vezes não duplica itens).
    const locked = await PantrySubmission.findOneAndUpdate({ _id: doc._id, userId: oid(userId), status: "conferencia" }, { $set: { status: "processando", processandoDesde: new Date() } }).lean<IPantrySubmission>()
    if (!locked) throw conflict("A conferência já foi salva ou cancelada.", "SUBMISSION_CHANGED")
    try {
        const existentes = await loadAllPantryItems(userId)
        const plan = planMerge(existentes.map(existingToMergeable), itens.map((item) => reviewToMergeable(item, photos)))
        const criados: string[] = []
        for (const criacao of plan.criacoes) {
            const _id = new Types.ObjectId()
            const fotos = await settlePhotos(userId, String(_id), criacao.dados.fotos)
            await PantryItem.create({ _id, userId: oid(userId), ...persistable(criacao.dados, fotos) })
            criados.push(String(_id))
        }
        const somados: string[] = []
        for (const atualizacao of plan.atualizacoes) {
            const fotos = await settlePhotos(userId, atualizacao.id, atualizacao.dados.fotos)
            await PantryItem.updateOne({ _id: oid(atualizacao.id), userId: oid(userId) }, { $set: persistable(atualizacao.dados, fotos) })
            somados.push(atualizacao.id)
        }
        await PantrySubmission.deleteOne({ _id: doc._id, userId: oid(userId) })
        await deleteStoredPhotos(
            userId,
            doc.fotos.map((foto) => foto.key),
        )
        await recordAudit({ userId, entidade: PANTRY_AUDIT_ENTITY, entidadeId: String(doc._id), acao: "SALVAR_DESPENSA", depois: { itensConferidos: itens.length, criados, somados } })
        return { criados: criados.length, somados: somados.length }
    } catch (error) {
        await PantrySubmission.updateOne({ _id: doc._id, userId: oid(userId) }, { $set: { status: "conferencia", processandoDesde: null } })
        throw error
    }
}
