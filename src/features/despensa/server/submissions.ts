import { randomUUID } from "node:crypto"
import { Types } from "mongoose"
import { uploadFile } from "@nandobfer/integracoes/storage-s3/server"
import { DomainError } from "@/lib/api/route"
import { runAfterResponse } from "@/lib/after-response"
import { recordAudit } from "@/lib/audit/record"
import { dbConnect } from "@/lib/db"
import { PantryItem, type IPantryItem } from "@/lib/db/models/PantryItem"
import { PantrySubmission, type IPantryDeparaReading, type IPantryNotaLine, type IPantrySubmission, type IPantrySubmissionPhoto } from "@/lib/db/models/PantrySubmission"
import { withTransaction } from "@/lib/db/transaction"
import { loggerFor } from "@/lib/logger"
import { publishUserEvent } from "@/lib/pusher/channels"
import { acceptableDetectedCodes } from "../barcode/gtin"
import { PANTRY_MESSAGES, PANTRY_PRODUCT_PHOTOS_MAX, PANTRY_SUBMISSION_EVENT, type PantryPhotoKind, type PantrySubmissionMode } from "../constants"
import { planMerge } from "../merge"
import { combineProductReading, decideProductSave } from "../product-reading"
import { reviewItemSchema, reviewProposalSchema, type PhotoUploadExtras, type ReviewItem, type SubmissionRef } from "../schemas"
import type { DeparaLineDto, DeparaReadingDto, PantrySaveResultDto, PantrySubmissionDto, PantrySubmissionEventDto } from "../types"
import { loadPantryAgentSettings, pantryAgentAvailability } from "./agent-settings"
import { PantryChangedError, SAVE_ATTEMPTS, assertStorable, capPhotos, discardCopies, existingToMergeable, isDuplicateKey, oid, pantryChanged, persistable, reviewToMergeable, settlePhotos, versionFilter, type MergePhoto } from "./item-persist"
import { PANTRY_AUDIT_ENTITY, loadAllPantryItems } from "./items"
import { submissionPhotoKey, validatePhoto } from "./photo-keys"
import { saveProductDirect } from "./product-save"
import { readPantrySubmission } from "./reader"
import { reconcileStaleDeparaReadings, reconcileStalePantrySubmissions } from "./reconcile"
import { flushPhotoDeletionQuietly, queuePhotoDeletion } from "./storage-trash"

/**
 * Envio à IA da Minha despensa (SOMENTE servidor): um envio aberto por pessoa, fotos uma por requisição no Storage,
 * leitura fora do ciclo HTTP (`runAfterResponse`) com aviso em `private-user-{id}`, conferência, salvar com as regras
 * de soma e cancelar. As fotos nunca vão para o banco nem para os logs: aqui só as chaves.
 *
 * Tipos de envio (decididos ao pedir a leitura): `nota` (foto de nota → depara, `server/depara.ts`), `produto` (só
 * fotos de UM produto → grava direto quando o código lido já está na despensa, senão conferência de 1 item) e `texto`.
 * Um envio guarda um tipo de foto só (409 `SUBMISSION_KIND_MISMATCH`).
 *
 * Toda mudança sobe a `revisao` do envio: salvar e cancelar só valem sobre o envio e a revisão que a tela mostrou
 * (aba antiga recebe 409). Cada leitura tem a própria `tentativa`: só ela grava o resultado.
 */

const conflict = (message: string, code: string) => new DomainError(409, message, code)
export const submissionChanged = () => conflict("O envio mudou em outra aba. A tela foi atualizada; confira e tente de novo.", "SUBMISSION_CHANGED")
const bump = { $inc: { revisao: 1 } }

/** Fotos do envio em si (as do produto novo de um item da nota ficam de fora). */
export const mainPhotos = (doc: Pick<IPantrySubmission, "fotos">) => (doc.fotos ?? []).filter((foto) => !foto.itemNota)

const finiteOrNull = (value: unknown) => (typeof value === "number" && Number.isFinite(value) ? value : null)
const textOrNull = (value: unknown) => (typeof value === "string" && value ? value : null)

function lineDto(raw: IPantryNotaLine): DeparaLineDto | null {
    const item = reviewItemSchema.safeParse(raw?.item)
    if (!item.success || typeof raw.chave !== "string") return null
    return { chave: raw.chave, descricao: typeof raw.descricao === "string" ? raw.descricao : item.data.nome, codigo: textOrNull(raw.codigo), quantidadeNota: finiteOrNull(raw.quantidadeNota), unidadeNota: textOrNull(raw.unidadeNota), valor: finiteOrNull(raw.valor), item: item.data }
}

function readingDto(raw: IPantryDeparaReading): DeparaReadingDto | null {
    if (typeof raw?.chave !== "string" || !["processando", "pronto", "vazio", "erro"].includes(raw.status)) return null
    const item = raw.item ? reviewProposalSchema.safeParse(raw.item) : null
    const fotos = Array.isArray(raw.fotos) ? raw.fotos.filter((id): id is string => typeof id === "string") : []
    return { chave: raw.chave, status: raw.status, item: item?.success ? item.data : null, existenteId: textOrNull(raw.existenteId), fotos, id: textOrNull(raw.id) }
}

export function toSubmissionDto(doc: IPantrySubmission): PantrySubmissionDto {
    const propostas = (doc.propostas ?? []).flatMap((raw) => {
        const parsed = reviewProposalSchema.safeParse(raw)
        return parsed.success ? [parsed.data] : []
    })
    return {
        id: String(doc._id),
        revisao: doc.revisao ?? 0,
        status: doc.status,
        modo: doc.modo ?? null,
        texto: doc.texto ?? "",
        fotos: (doc.fotos ?? []).map(({ id, tipo, nome, mediaType, codigos, itemNota }) => ({ id, tipo, nome, mediaType, codigos: codigos ?? [], itemNota: itemNota ?? null })),
        propostas,
        linhasNota: (doc.linhasNota ?? []).flatMap((raw) => lineDto(raw) ?? []),
        deparaLeituras: (doc.deparaLeituras ?? []).flatMap((raw) => readingDto(raw) ?? []),
        semItens: Boolean(doc.semItens),
        erro: doc.erro ?? null,
    }
}

async function findOpen(userId: string): Promise<IPantrySubmission | null> {
    return PantrySubmission.findOne({ userId: oid(userId) }).lean<IPantrySubmission>()
}

/** Envio aberto da pessoa (`null` sem envio). Leituras paradas há mais de 15 min viram erro aqui. */
export async function getOpenSubmission(userId: string, now = new Date()): Promise<PantrySubmissionDto | null> {
    await dbConnect()
    await reconcileStalePantrySubmissions(now, userId)
    await reconcileStaleDeparaReadings(now, userId)
    const doc = await findOpen(userId)
    return doc ? toSubmissionDto(doc) : null
}

const freshRow = (userId: string) => ({ userId: oid(userId), status: "rascunho" as const, modo: null, texto: "", fotos: [], propostas: [], linhasNota: [], deparaLeituras: [], semItens: false, erro: null, processandoDesde: null, revisao: 0, tentativa: null })

/** Envio aberto, criado como rascunho quando não existe (índice único por pessoa: corrida vira o mesmo envio). */
async function ensureOpen(userId: string): Promise<IPantrySubmission> {
    const doc = await PantrySubmission.findOneAndUpdate({ userId: oid(userId) }, { $setOnInsert: freshRow(userId) }, { upsert: true, new: true }).lean<IPantrySubmission>()
    if (!doc) throw new Error("Envio não criado")
    return doc
}

/**
 * Rascunho para a fila de fotos se prender antes do primeiro upload: devolve o envio aberto (ou cria um). A fila manda
 * esse `envioId` em toda foto, então uma falha no meio nunca deixa as seguintes caírem noutro rascunho.
 */
export async function openSubmissionDraft(userId: string): Promise<PantrySubmissionDto> {
    await dbConnect()
    return toSubmissionDto(await ensureOpen(userId))
}

/** Insere um rascunho novo; se a pessoa já tem envio aberto, 409 `SUBMISSION_CHANGED` (nada é alterado). */
async function insertFreshSubmission(userId: string): Promise<IPantrySubmission> {
    const row = freshRow(userId)
    try {
        const created = await PantrySubmission.create(row)
        const now = new Date()
        return { ...row, _id: created._id, createdAt: now, updatedAt: now }
    } catch (error) {
        if (isDuplicateKey(error)) throw submissionChanged()
        throw error
    }
}

const EDITABLE = ["rascunho", "erro"] as const
const assertEditable = (doc: IPantrySubmission) => {
    if (doc.status === "processando") throw conflict("Aguarde a leitura do envio terminar.", "SUBMISSION_PROCESSING")
    if (doc.status === "conferencia") throw conflict("Salve ou cancele a conferência antes de mudar o envio.", "SUBMISSION_IN_REVIEW")
}

/** Foto do produto novo de um item da nota: só no depara aberto, com o item na nota e sem leitura dele em andamento. */
function assertDeparaPhotoAllowed(doc: IPantrySubmission, itemNota: string): void {
    if (doc.modo !== "nota" || doc.status !== "conferencia") throw conflict("A foto do produto novo só entra no depara da nota.", "SUBMISSION_NOT_IN_DEPARA")
    if (!(doc.linhasNota ?? []).some((linha) => linha.chave === itemNota)) throw new DomainError(404, "Item da nota não encontrado.", "NOT_FOUND")
    if ((doc.deparaLeituras ?? []).some((row) => row.chave === itemNota && row.status === "processando")) throw conflict("Aguarde a leitura deste produto terminar.", "SUBMISSION_PROCESSING")
}

/** Filtro da revisão lida (envio antigo sem ela conta como 0). */
const revisionFilter = (doc: Pick<IPantrySubmission, "revisao">) => (doc.revisao ? doc.revisao : { $in: [0, null] })

/** Leituras do depara sem a do item `chave`: as fotos dele mudaram, o resultado lido antes deixa de valer. */
const withoutReading = (doc: IPantrySubmission, chave: string) => (doc.deparaLeituras ?? []).filter((row) => row.chave !== chave)

/**
 * A foto pode entrar neste envio agora: o estado, o tipo e o teto. Conferido antes do upload e de novo sobre o estado
 * que a gravação vai usar (a escrita só vale sobre a revisão conferida).
 */
function assertPhotoFits(doc: IPantrySubmission, tipo: PantryPhotoKind, itemNota: string | null): void {
    const limitReached = () => new DomainError(400, PANTRY_MESSAGES.productPhotoLimit, "PHOTO_LIMIT")
    if (itemNota) {
        if (tipo !== "embalagem") throw new DomainError(400, "A foto do produto novo é de embalagem.", "VALIDATION_ERROR")
        assertDeparaPhotoAllowed(doc, itemNota)
        if (doc.fotos.filter((foto) => foto.itemNota === itemNota).length >= PANTRY_PRODUCT_PHOTOS_MAX) throw limitReached()
        return
    }
    assertEditable(doc)
    const main = mainPhotos(doc)
    if (main.some((foto) => foto.tipo !== tipo)) throw conflict(PANTRY_MESSAGES.kindMismatch, "SUBMISSION_KIND_MISMATCH")
    if (tipo === "embalagem" && main.length >= PANTRY_PRODUCT_PHOTOS_MAX) throw limitReached()
}

/**
 * Acrescenta uma foto. Com `envioId` (o rascunho que a tela começou), só vale para ESSE envio: descartado ou trocado,
 * responde 409 em vez de criar outro. Sem `envioId`, cria o rascunho quando não há envio aberto.
 *
 * Um envio guarda fotos de um tipo só (produto ou nota): o outro tipo responde 409 `SUBMISSION_KIND_MISMATCH`; um
 * produto aceita até 8 fotos (400 `PHOTO_LIMIT`). `extras.codigos`: códigos lidos no aparelho (só os aceitos ficam).
 * `extras.itemNota`: foto do produto novo daquele item da nota (no depara aberto, também até 8; a leitura anterior
 * do item deixa de valer).
 *
 * As regras valem também na escrita: ela só grava sobre a revisão conferida. Outra foto, uma leitura começada ou o
 * descarte no meio do upload fazem reler e conferir de novo; recusada, a foto enviada é apagada.
 */
export async function addSubmissionPhoto(userId: string, file: File, tipo: PantryPhotoKind, envioId?: string | null, extras: PhotoUploadExtras = { codigos: [], itemNota: null }): Promise<PantrySubmissionDto> {
    validatePhoto(file)
    await dbConnect()
    let doc: IPantrySubmission | null
    if (envioId) {
        doc = Types.ObjectId.isValid(envioId) ? await PantrySubmission.findOne({ _id: oid(envioId), userId: oid(userId) }).lean<IPantrySubmission>() : null
        if (!doc) throw submissionChanged()
    } else {
        doc = await ensureOpen(userId)
    }
    const itemNota = extras.itemNota ?? null
    assertPhotoFits(doc, tipo, itemNota)
    const id = randomUUID()
    const photo: IPantrySubmissionPhoto = { id, key: submissionPhotoKey(userId, String(doc._id), id, file.type), tipo, mediaType: file.type, nome: file.name.slice(0, 120), codigos: acceptableDetectedCodes(extras.codigos), itemNota }
    await uploadFile(photo.key, new Uint8Array(await file.arrayBuffer()), file.type)
    const discard = async () => {
        await queuePhotoDeletion(userId, [photo.key])
        await flushPhotoDeletionQuietly([photo.key])
    }
    let current: IPantrySubmission | null = doc
    for (let attempt = 1; current && attempt <= SAVE_ATTEMPTS; attempt += 1) {
        try {
            assertPhotoFits(current, tipo, itemNota)
        } catch (error) {
            await discard()
            throw error
        }
        const set: Record<string, unknown> = { semItens: false }
        if (itemNota) set.deparaLeituras = withoutReading(current, itemNota)
        const updated = await PantrySubmission.findOneAndUpdate({ _id: current._id, userId: oid(userId), revisao: revisionFilter(current) }, { $push: { fotos: photo }, $set: set, ...bump }, { new: true }).lean<IPantrySubmission>()
        if (updated) return toSubmissionDto(updated)
        current = await PantrySubmission.findOne({ _id: current._id, userId: oid(userId) }).lean<IPantrySubmission>()
    }
    await discard()
    throw submissionChanged()
}

export async function removeSubmissionPhoto(userId: string, photoId: string): Promise<PantrySubmissionDto> {
    await dbConnect()
    const doc = await findOpen(userId)
    const photo = doc?.fotos.find((row) => row.id === photoId)
    if (!doc || !photo) throw new DomainError(404, "Foto não encontrada", "NOT_FOUND")
    if (photo.itemNota) assertDeparaPhotoAllowed(doc, photo.itemNota)
    else assertEditable(doc)
    const status: IPantrySubmission["status"][] = photo.itemNota ? ["conferencia"] : [...EDITABLE]
    // Foto do produto novo de um item da nota: a leitura das fotos anteriores deixa de valer (só sobre a revisão lida).
    const filter = photo.itemNota ? { _id: doc._id, userId: oid(userId), status: { $in: status }, revisao: revisionFilter(doc) } : { _id: doc._id, userId: oid(userId), status: { $in: status } }
    const update = photo.itemNota ? { $pull: { fotos: { id: photoId } }, $set: { deparaLeituras: withoutReading(doc, photo.itemNota) }, ...bump } : { $pull: { fotos: { id: photoId } }, ...bump }
    const updated = await withTransaction(async (session) => {
        const row = await PantrySubmission.findOneAndUpdate(filter, update, { new: true, session }).lean<IPantrySubmission>()
        if (row) await queuePhotoDeletion(userId, [photo.key], session)
        return row
    })
    if (!updated) throw submissionChanged()
    await flushPhotoDeletionQuietly([photo.key])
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

/** Aviso em tempo real (payload mínimo: ids, estado e números; nada do conteúdo do envio). */
export async function notifySubmission(userId: string, payload: PantrySubmissionEventDto): Promise<void> {
    try {
        await publishUserEvent(userId, PANTRY_SUBMISSION_EVENT, { ...payload })
    } catch (error) {
        loggerFor({ userId }).warn({ err: error instanceof Error ? error.message : String(error) }, "[despensa] Aviso em tempo real não enviado")
    }
}

/** Tipo do envio pelas fotos: nota (alguma foto de nota), produto (só fotos de embalagem) ou texto (sem fotos). */
export function submissionModeOf(doc: Pick<IPantrySubmission, "fotos">): PantrySubmissionMode {
    const main = mainPhotos(doc)
    if (main.some((foto) => foto.tipo === "nota")) return "nota"
    return main.length ? "produto" : "texto"
}

/**
 * Pede a leitura do envio que a tela mostrava (`shown`; `null` = tela sem envio): grava o texto, decide o tipo, marca
 * `processando` com uma tentativa nova e devolve na hora (a rota responde 202). A leitura roda depois da resposta. Envio
 * trocado ou mudado em outra aba: 409, sem tocar no envio aberto. Sem agente configurado: 409 com a mensagem da tela.
 */
export async function startSubmissionReading(userId: string, texto: string, shown: SubmissionRef | null, now = new Date()): Promise<PantrySubmissionDto> {
    await dbConnect()
    const { settings } = await loadPantryAgentSettings()
    const availability = await pantryAgentAvailability(settings)
    if (!availability.available) throw conflict(PANTRY_MESSAGES.agentUnavailable, "PANTRY_AGENT_UNAVAILABLE")
    await reconcileStalePantrySubmissions(now, userId)
    let doc: IPantrySubmission | null
    if (shown) {
        doc = Types.ObjectId.isValid(shown.id) ? await PantrySubmission.findOne({ _id: oid(shown.id), userId: oid(userId) }).lean<IPantrySubmission>() : null
        if (!doc || (doc.revisao ?? 0) !== shown.revisao) throw submissionChanged()
    } else {
        // Tela sem envio: só vale para um envio NOVO, criado por inserção. Qualquer envio que já exista (mesmo um rascunho
        // vazio aberto em outra aba) não é o que a tela via: o índice único por pessoa recusa a inserção e vira 409, sem
        // tocar no registro existente (nem no `updatedAt` que a limpeza usa).
        doc = await insertFreshSubmission(userId)
    }
    assertEditable(doc)
    if (!texto.trim() && mainPhotos(doc).length === 0) throw new DomainError(400, PANTRY_MESSAGES.emptySubmission, "SUBMISSION_EMPTY")
    const tentativa = randomUUID()
    const updated = await PantrySubmission.findOneAndUpdate(
        { _id: doc._id, userId: oid(userId), status: { $in: EDITABLE }, revisao: doc.revisao ?? 0 },
        { $set: { status: "processando", modo: submissionModeOf(doc), texto, semItens: false, erro: null, propostas: [], linhasNota: [], deparaLeituras: [], processandoDesde: now, tentativa }, ...bump },
        { new: true },
    ).lean<IPantrySubmission>()
    if (!updated) throw submissionChanged()
    const id = String(updated._id)
    runAfterResponse("despensa-ler-envio", () => processSubmission(userId, id, tentativa))
    return toSubmissionDto(updated)
}

/** Itens da despensa no contexto do agente (nomes, categorias e embalagem). */
export const promptPantryOf = (despensa: readonly IPantryItem[]) =>
    despensa.map((item) => ({
        nome: item.nome,
        categorias: item.categorias ?? [],
        embalagem: item.embalagem ? { embalagem: item.embalagem, conteudoValor: item.conteudoValor ?? null, conteudoUnidade: item.conteudoUnidade ?? null } : null,
        updatedAt: new Date(item.updatedAt ?? 0),
    }))

/**
 * Leitura em segundo plano. Só grava se o envio ainda estiver em `processando` NESTA tentativa: cancelado, expirado ou
 * substituído por uma leitura nova, o resultado é descartado.
 *
 * - `nota`: os itens da nota vão para o depara (`linhasNota`).
 * - `produto`: o código lido no aparelho e o rótulo lido pela IA viram UM produto (`combineProductReading`). Código de
 *   um produto já cadastrado: grava direto (`saveProductDirect`) e avisa `gravado`; senão, conferência de 1 item. A IA
 *   falhando não inutiliza o código: só vira `erro` quando também não há código aproveitável.
 * - `texto` (e envio antigo): conferência com os itens lidos.
 */
export async function processSubmission(userId: string, submissionId: string, tentativa: string): Promise<void> {
    await dbConnect()
    const current = { _id: oid(submissionId), userId: oid(userId), status: "processando" as const, tentativa }
    const doc = await PantrySubmission.findOne(current).lean<IPantrySubmission>()
    if (!doc) return
    const modo = doc.modo ?? "texto"
    const fotos = mainPhotos(doc)
    const [{ settings }, despensa] = await Promise.all([loadPantryAgentSettings(), loadAllPantryItems(userId)])
    // A corrente que vai executar é conferida de novo aqui: entre o 202 e agora a configuração ou o catálogo podem ter
    // mudado (ex.: uma reserva passou a ser sabidamente sem imagem). Indisponível: erro recuperável, sem chamar a IA.
    const availability = await pantryAgentAvailability(settings)
    const result: Awaited<ReturnType<typeof readPantrySubmission>> = availability.available
        ? await readPantrySubmission({ userId, submissionId, texto: doc.texto, fotos, despensa: promptPantryOf(despensa), settings, modo })
        : { kind: "erro", motivo: availability.reason ?? "Agente indisponível" }
    const base = { processandoDesde: null, tentativa: null }
    const failed = { ...base, status: "erro", propostas: [], semItens: false, erro: PANTRY_MESSAGES.readFailed }
    const empty = { ...base, status: "rascunho", propostas: [], semItens: true, erro: null }
    let set: Record<string, unknown>
    if (result.kind === "erro" && modo !== "produto") set = failed
    else if (modo === "nota") set = result.kind === "itens" && result.linhas?.length ? { ...base, status: "conferencia", propostas: [], linhasNota: result.linhas, deparaLeituras: [], semItens: false, erro: null } : empty
    else if (modo === "produto") {
        // Nenhuma leitura bloqueia a outra: com a IA falhando, o código lido no aparelho ainda vale (só o código).
        const reading = combineProductReading({ codigosDasFotos: fotos.map((foto) => foto.codigos ?? []), itens: result.kind === "itens" ? result.itens : [], fotos: fotos.map((foto) => foto.id), newKey: () => randomUUID() })
        if (!reading.item) set = result.kind === "erro" ? failed : empty
        else {
            const decision = decideProductSave(reading, despensa.map((item) => ({ id: String(item._id), codigoBarras: item.codigoBarras ?? null })))
            if (decision.tipo === "direto") {
                const saved = await saveProductDirect({ userId, doc, itemId: decision.itemId, reading })
                if (saved.kind === "descartado") return
                if (saved.kind === "gravado") {
                    await notifySubmission(userId, { id: submissionId, status: "gravado", itemId: saved.itemId, embalagens: saved.embalagens, fotosDescartadas: saved.fotosDescartadas })
                    return
                }
            }
            set = { ...base, status: "conferencia", propostas: [reading.item], semItens: false, erro: null }
        }
    } else set = result.kind === "itens" ? { ...base, status: "conferencia", propostas: result.itens, semItens: false, erro: null } : empty
    const updated = await PantrySubmission.updateOne(current, { $set: set, ...bump })
    if (updated.modifiedCount) await notifySubmission(userId, { id: submissionId, status: set.status as PantrySubmissionDto["status"] })
}

/**
 * Cancela o envio (rascunho, erro ou conferência) que a tela mostrou: apaga o envio e registra as fotos para exclusão
 * na mesma transação; nada é gravado na despensa. Envio trocado ou mudado em outra aba: 409.
 */
export async function cancelSubmission(userId: string, ref: SubmissionRef): Promise<void> {
    await dbConnect()
    if (!Types.ObjectId.isValid(ref.id)) throw submissionChanged()
    const removed = await withTransaction(async (session) => {
        const row = await PantrySubmission.findOneAndDelete({ _id: oid(ref.id), userId: oid(userId), revisao: ref.revisao }, { session }).lean<IPantrySubmission>()
        if (row) await queuePhotoDeletion(userId, row.fotos.map((foto) => foto.key), session)
        return row
    })
    if (!removed) throw submissionChanged()
    await flushPhotoDeletionQuietly(removed.fotos.map((foto) => foto.key))
}

/** Itens enviados = subconjunto das propostas desta conferência (chaves únicas, sem item que a IA não propôs). */
function assertProposedKeys(doc: IPantrySubmission, itens: readonly ReviewItem[]): void {
    const proposed = new Set(toSubmissionDto(doc).propostas.map((item) => item.chave))
    const seen = new Set<string>()
    for (const item of itens) {
        if (!proposed.has(item.chave) || seen.has(item.chave)) throw new DomainError(400, "A conferência só pode salvar os itens que a IA propôs, cada um uma vez.", "REVIEW_ITEM_UNKNOWN")
        seen.add(item.chave)
    }
}

/**
 * Salva a conferência que a tela mostrou (`id` + `revisao`). Numa única transação: soma pelas regras (`planMerge`) com
 * cada item existente gravado só sobre a versão lida, cria os novos, apaga o envio e registra as fotos dele para
 * exclusão. As fotos usadas são copiadas para a pasta do item ANTES (chaves do item); se a transação falhar, as cópias
 * são descartadas e nada fica gravado, então tentar de novo não soma em dobro. Item alterado no meio: refaz o plano.
 * Fotos acrescentadas a um produto não trocam a capa dele e param no teto (as que passam são contadas).
 */
export async function saveSubmissionReview(userId: string, input: SubmissionRef & { itens: readonly ReviewItem[] }): Promise<PantrySaveResultDto> {
    await dbConnect()
    if (!Types.ObjectId.isValid(input.id)) throw submissionChanged()
    const doc = await PantrySubmission.findOne({ _id: oid(input.id), userId: oid(userId) }).lean<IPantrySubmission>()
    if (!doc || doc.revisao !== input.revisao || doc.status !== "conferencia" || doc.modo === "nota") throw submissionChanged()
    assertProposedKeys(doc, input.itens)
    const itens = input.itens
    const photos = new Map(mainPhotos(doc).filter((foto) => foto.tipo === "embalagem").map((foto) => [foto.id, foto]))
    const envioKeys = doc.fotos.map((foto) => foto.key)

    for (let attempt = 1; ; attempt += 1) {
        const copied: string[] = []
        const token = randomUUID()
        try {
            const existentes = (await loadAllPantryItems(userId)).map(existingToMergeable)
            const versions = new Map(existentes.map((item) => [item.id, item.versao]))
            const plan = planMerge<MergePhoto>(existentes, itens.map((item) => reviewToMergeable(item, photos)))
            assertStorable([...plan.criacoes, ...plan.atualizacoes].map((row) => row.dados))
            let fotosDescartadas = 0
            const creations: (ReturnType<typeof persistable> & { _id: Types.ObjectId; userId: Types.ObjectId; versao: number })[] = []
            for (const criacao of plan.criacoes) {
                const _id = new Types.ObjectId()
                const capped = capPhotos(criacao.dados.fotos)
                fotosDescartadas += capped.descartadas
                creations.push({ _id, userId: oid(userId), versao: 0, ...persistable(criacao.dados, await settlePhotos(userId, String(_id), capped.fotos, copied, token)) })
            }
            const updates: { id: string; versao: number; dados: ReturnType<typeof persistable> }[] = []
            for (const atualizacao of plan.atualizacoes) {
                const capped = capPhotos(atualizacao.dados.fotos)
                fotosDescartadas += capped.descartadas
                updates.push({ id: atualizacao.id, versao: versions.get(atualizacao.id) ?? 0, dados: persistable(atualizacao.dados, await settlePhotos(userId, atualizacao.id, capped.fotos, copied, token)) })
            }
            await withTransaction(async (session) => {
                for (const update of updates) {
                    const result = await PantryItem.updateOne({ _id: oid(update.id), userId: oid(userId), versao: versionFilter(update.versao) }, { $set: update.dados, $inc: { versao: 1 } }, { session })
                    if (!result.matchedCount) throw new PantryChangedError()
                }
                if (creations.length) await PantryItem.insertMany(creations, { session })
                const removed = await PantrySubmission.deleteOne({ _id: doc._id, userId: oid(userId), revisao: input.revisao, status: "conferencia" }, { session })
                if (!removed.deletedCount) throw submissionChanged()
                await queuePhotoDeletion(userId, envioKeys, session)
            })
            await flushPhotoDeletionQuietly(envioKeys)
            const criados = creations.map((row) => String(row._id))
            const somados = updates.map((row) => row.id)
            await recordAudit({ userId, entidade: PANTRY_AUDIT_ENTITY, entidadeId: String(doc._id), acao: "SALVAR_DESPENSA", depois: { itensConferidos: itens.length, criados, somados, modo: doc.modo ?? "texto", fotosDescartadas } })
            return { criados: criados.length, somados: somados.length, fotosDescartadas }
        } catch (error) {
            // Nada foi gravado: as cópias na pasta dos itens não têm referência e vão para a exclusão.
            await discardCopies(userId, copied)
            // Outro salvamento gravou o mesmo código de barras no meio (índice único): o plano é refeito e soma nele.
            if (error instanceof PantryChangedError || isDuplicateKey(error)) {
                if (attempt < SAVE_ATTEMPTS) continue
                throw pantryChanged()
            }
            throw error
        }
    }
}
