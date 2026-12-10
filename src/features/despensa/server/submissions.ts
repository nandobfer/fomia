import { randomUUID } from "node:crypto"
import { Types } from "mongoose"
import { copyFile, uploadFile } from "@nandobfer/integracoes/storage-s3/server"
import { DomainError } from "@/lib/api/route"
import { runAfterResponse } from "@/lib/after-response"
import { recordAudit } from "@/lib/audit/record"
import { dbConnect } from "@/lib/db"
import { PantryItem, type IPantryItem, type IPantryPhoto } from "@/lib/db/models/PantryItem"
import { PantrySubmission, type IPantrySubmission, type IPantrySubmissionPhoto } from "@/lib/db/models/PantrySubmission"
import { withTransaction } from "@/lib/db/transaction"
import { loggerFor } from "@/lib/logger"
import { publishUserEvent } from "@/lib/pusher/channels"
import { PANTRY_MESSAGES, PANTRY_PHOTO_EXTENSIONS, PANTRY_PHOTO_MAX_BYTES, PANTRY_PHOTO_MIME_TYPES, PANTRY_SUBMISSION_EVENT, scanPendingMessage, type PantryPhotoKind } from "../constants"
import { planMerge, type MergeableItem } from "../merge"
import { normalizeBarcode, normalizeName, uniqueCategories } from "../normalize"
import { implicitScannedKey } from "../scanner/review-link"
import { isStorableQuantity } from "../units"
import { EMPTY_NUTRITION, reviewItemSchema, type ReviewItem, type ScanPhotoFields, type SubmissionRef } from "../schemas"
import type { PantrySaveResultDto, PantrySubmissionDto } from "../types"
import { loadPantryAgentSettings, pantryAgentAvailability } from "./agent-settings"
import { PANTRY_AUDIT_ENTITY, loadAllPantryItems } from "./items"
import { readPantrySubmission } from "./reader"
import { reconcileStalePantrySubmissions } from "./reconcile"
import { flushPhotoDeletionQuietly, queuePhotoDeletion } from "./storage-trash"

/**
 * Envio à IA da Minha despensa (SOMENTE servidor): um envio aberto por pessoa, fotos uma por requisição no Storage,
 * leitura fora do ciclo HTTP (`runAfterResponse`) com aviso em `private-user-{id}`, conferência, salvar com as regras
 * de soma e cancelar. As fotos nunca vão para o banco nem para os logs: aqui só as chaves.
 *
 * Toda mudança sobe a `revisao` do envio: salvar e cancelar só valem sobre o envio e a revisão que a tela mostrou
 * (aba antiga recebe 409). Cada leitura tem a própria `tentativa`: só ela grava o resultado.
 */

const oid = (id: string) => new Types.ObjectId(id)
const conflict = (message: string, code: string) => new DomainError(409, message, code)
const submissionChanged = () => conflict("O envio mudou em outra aba. A tela foi atualizada; confira e tente de novo.", "SUBMISSION_CHANGED")
const bump = { $inc: { revisao: 1 } }
const scanPending = (codigo: string) => conflict(scanPendingMessage(codigo), "SCAN_PENDING")

export function toSubmissionDto(doc: IPantrySubmission): PantrySubmissionDto {
    const propostas = (doc.propostas ?? []).flatMap((raw) => {
        const parsed = reviewItemSchema.safeParse(raw)
        return parsed.success ? [parsed.data] : []
    })
    return {
        id: String(doc._id),
        revisao: doc.revisao ?? 0,
        status: doc.status,
        texto: doc.texto ?? "",
        fotos: (doc.fotos ?? []).map(({ id, tipo, nome, mediaType, papel }) => ({ id, tipo, nome, mediaType, papel: papel ?? null })),
        propostas,
        semItens: Boolean(doc.semItens),
        erro: doc.erro ?? null,
        escaneado: doc.codigoEscaneado ? { codigo: doc.codigoEscaneado } : null,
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
        { $setOnInsert: { userId: oid(userId), status: "rascunho", texto: "", fotos: [], propostas: [], semItens: false, erro: null, processandoDesde: null, revisao: 0, tentativa: null, codigoEscaneado: null } },
        { upsert: true, new: true },
    ).lean<IPantrySubmission>()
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

const isDuplicateKey = (error: unknown) => typeof error === "object" && error !== null && (error as { code?: unknown }).code === 11000

/** Insere um rascunho novo; se a pessoa já tem envio aberto, 409 `SUBMISSION_CHANGED` (nada é alterado). */
async function insertFreshSubmission(userId: string): Promise<IPantrySubmission> {
    const row = { userId: oid(userId), status: "rascunho" as const, texto: "", fotos: [], propostas: [], semItens: false, erro: null, processandoDesde: null, revisao: 0, tentativa: null, codigoEscaneado: null }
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

export function validatePhoto(file: { type: string; size: number }): void {
    if (!(PANTRY_PHOTO_MIME_TYPES as readonly string[]).includes(file.type)) throw new DomainError(400, PANTRY_MESSAGES.photoInvalidType, "PHOTO_INVALID_TYPE")
    if (file.size <= 0 || file.size > PANTRY_PHOTO_MAX_BYTES) throw new DomainError(400, PANTRY_MESSAGES.photoTooLarge, "PHOTO_TOO_LARGE")
}

const extensionOf = (mediaType: string) => PANTRY_PHOTO_EXTENSIONS[mediaType as keyof typeof PANTRY_PHOTO_EXTENSIONS] ?? "jpg"
export const submissionPhotoKey = (userId: string, submissionId: string, photoId: string, mediaType: string) => `despensa/${userId}/envios/${submissionId}/${photoId}.${extensionOf(mediaType)}`
/** Chave da foto no item; `token` é da tentativa de salvamento (dois salvamentos concorrentes nunca dividem a chave). */
export const itemPhotoKey = (userId: string, itemId: string, photoId: string, mediaType: string, token: string) => `despensa/${userId}/itens/${itemId}/${photoId}-${token}.${extensionOf(mediaType)}`

/**
 * Acrescenta uma foto. Com `envioId` (o rascunho que a tela começou), só vale para ESSE envio: descartado ou trocado,
 * responde 409 em vez de criar outro. Sem `envioId`, cria o rascunho quando não há envio aberto.
 *
 * `scan` (escaneador): a foto é do produto escaneado. Só entra se o envio não tem outro produto escaneado pendente
 * (`codigoEscaneado` vazio ou o mesmo); grava o código e o `papel` da foto. Outro código: 409 `SCAN_PENDING`.
 */
export async function addSubmissionPhoto(userId: string, file: File, tipo: PantryPhotoKind, envioId?: string | null, scan?: ScanPhotoFields | null): Promise<PantrySubmissionDto> {
    validatePhoto(file)
    await dbConnect()
    let doc: IPantrySubmission | null
    if (envioId) {
        doc = Types.ObjectId.isValid(envioId) ? await PantrySubmission.findOne({ _id: oid(envioId), userId: oid(userId) }).lean<IPantrySubmission>() : null
        if (!doc) throw submissionChanged()
    } else {
        doc = await ensureOpen(userId)
    }
    assertEditable(doc)
    if (scan && doc.codigoEscaneado && doc.codigoEscaneado !== scan.codigoEscaneado) throw scanPending(doc.codigoEscaneado)
    const id = randomUUID()
    const photo: IPantrySubmissionPhoto = { id, key: submissionPhotoKey(userId, String(doc._id), id, file.type), tipo, mediaType: file.type, nome: file.name.slice(0, 120), ...(scan ? { papel: scan.papel } : {}) }
    await uploadFile(photo.key, new Uint8Array(await file.arrayBuffer()), file.type)
    const filter = { _id: doc._id, userId: oid(userId), status: { $in: EDITABLE }, ...(scan ? { codigoEscaneado: { $in: [null, scan.codigoEscaneado] } } : {}) }
    const updated = await PantrySubmission.findOneAndUpdate(filter, { $push: { fotos: photo }, $set: { semItens: false, ...(scan ? { codigoEscaneado: scan.codigoEscaneado } : {}) }, ...bump }, { new: true }).lean<IPantrySubmission>()
    if (!updated) {
        await queuePhotoDeletion(userId, [photo.key])
        await flushPhotoDeletionQuietly([photo.key])
        // Outro produto escaneado entrou no meio (outra aba): diz qual, em vez do 409 genérico.
        const current = scan ? await PantrySubmission.findOne({ _id: doc._id, userId: oid(userId) }).lean<IPantrySubmission>() : null
        if (current?.codigoEscaneado && current.codigoEscaneado !== scan?.codigoEscaneado) throw scanPending(current.codigoEscaneado)
        throw submissionChanged()
    }
    return toSubmissionDto(updated)
}

export async function removeSubmissionPhoto(userId: string, photoId: string): Promise<PantrySubmissionDto> {
    await dbConnect()
    const doc = await findOpen(userId)
    const photo = doc?.fotos.find((row) => row.id === photoId)
    if (!doc || !photo) throw new DomainError(404, "Foto não encontrada", "NOT_FOUND")
    assertEditable(doc)
    const updated = await withTransaction(async (session) => {
        const row = await PantrySubmission.findOneAndUpdate({ _id: doc._id, userId: oid(userId), status: { $in: EDITABLE } }, { $pull: { fotos: { id: photoId } }, ...bump }, { new: true, session }).lean<IPantrySubmission>()
        if (row) await queuePhotoDeletion(userId, [photo.key], session)
        return row
    })
    if (!updated) throw submissionChanged()
    await flushPhotoDeletionQuietly([photo.key])
    return toSubmissionDto(updated)
}

/**
 * Descarta só o produto escaneado do envio que a tela mostrou (rascunho ou erro): tira as fotos com `papel`, limpa o
 * código, o aviso de nenhum item e o erro (um envio em `erro` volta a `rascunho`) e registra as fotos para exclusão, na
 * mesma transação. O resto do envio fica. Envio ausente ou de outra conta: 404; revisão ou estado incompatível: 409.
 */
export async function discardScannedProduct(userId: string, ref: SubmissionRef): Promise<PantrySubmissionDto> {
    await dbConnect()
    const notFound = () => new DomainError(404, "Envio não encontrado.", "NOT_FOUND")
    if (!Types.ObjectId.isValid(ref.id)) throw notFound()
    const doc = await PantrySubmission.findOne({ _id: oid(ref.id), userId: oid(userId) }).lean<IPantrySubmission>()
    if (!doc) throw notFound()
    if ((doc.revisao ?? 0) !== ref.revisao) throw submissionChanged()
    assertEditable(doc)
    const scanned = doc.fotos.filter((foto) => foto.papel)
    const keys = scanned.map((foto) => foto.key)
    const updated = await withTransaction(async (session) => {
        const row = await PantrySubmission.findOneAndUpdate(
            { _id: doc._id, userId: oid(userId), revisao: ref.revisao, status: { $in: EDITABLE } },
            { $pull: { fotos: { id: { $in: scanned.map((foto) => foto.id) } } }, $set: { codigoEscaneado: null, semItens: false, erro: null, status: "rascunho" }, ...bump },
            { new: true, session },
        ).lean<IPantrySubmission>()
        if (row && keys.length) await queuePhotoDeletion(userId, keys, session)
        return row
    })
    if (!updated) throw submissionChanged()
    if (keys.length) await flushPhotoDeletionQuietly(keys)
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
 * Pede a leitura do envio que a tela mostrava (`shown`; `null` = tela sem envio): grava o texto, marca `processando`
 * com uma tentativa nova e devolve na hora (a rota responde 202). A leitura roda depois da resposta. Envio trocado ou
 * mudado em outra aba: 409, sem tocar no envio aberto. Sem agente configurado: 409 com a mensagem da tela.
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
    if (!texto.trim() && doc.fotos.length === 0) throw new DomainError(400, PANTRY_MESSAGES.emptySubmission, "SUBMISSION_EMPTY")
    const tentativa = randomUUID()
    const updated = await PantrySubmission.findOneAndUpdate(
        { _id: doc._id, userId: oid(userId), status: { $in: EDITABLE }, revisao: doc.revisao ?? 0 },
        { $set: { status: "processando", texto, semItens: false, erro: null, propostas: [], processandoDesde: now, tentativa }, ...bump },
        { new: true },
    ).lean<IPantrySubmission>()
    if (!updated) throw submissionChanged()
    const id = String(updated._id)
    runAfterResponse("despensa-ler-envio", () => processSubmission(userId, id, tentativa))
    return toSubmissionDto(updated)
}

/**
 * Só atribui o código e 1 embalagem quando a proposta única veio das fotos do produto escaneado.
 */
function withScannedSingleItem(itens: ReviewItem[], codigoEscaneado: string | null, fotos: readonly IPantrySubmissionPhoto[]): ReviewItem[] {
    if (!codigoEscaneado || !implicitScannedKey(itens, fotos)) return itens
    return [{ ...itens[0]!, codigoBarras: codigoEscaneado, quantidade: 1 }]
}

/**
 * Leitura em segundo plano. Só grava se o envio ainda estiver em `processando` NESTA tentativa: cancelado, expirado ou
 * substituído por uma leitura nova, o resultado é descartado.
 */
export async function processSubmission(userId: string, submissionId: string, tentativa: string): Promise<void> {
    await dbConnect()
    const current = { _id: oid(submissionId), userId: oid(userId), status: "processando" as const, tentativa }
    const doc = await PantrySubmission.findOne(current).lean<IPantrySubmission>()
    if (!doc) return
    const [{ settings }, despensa] = await Promise.all([loadPantryAgentSettings(), loadAllPantryItems(userId)])
    // A corrente que vai executar é conferida de novo aqui: entre o 202 e agora a configuração ou o catálogo podem ter
    // mudado (ex.: uma reserva passou a ser sabidamente sem imagem). Indisponível: erro recuperável, sem chamar a IA.
    const availability = await pantryAgentAvailability(settings)
    const result: Awaited<ReturnType<typeof readPantrySubmission>> = availability.available
        ? await readPantrySubmission({
              userId,
              submissionId,
              texto: doc.texto,
              fotos: doc.fotos,
              despensa: despensa.map((item) => ({
                  nome: item.nome,
                  categorias: item.categorias ?? [],
                  embalagem: item.embalagem ? { embalagem: item.embalagem, conteudoValor: item.conteudoValor ?? null, conteudoUnidade: item.conteudoUnidade ?? null } : null,
                  updatedAt: new Date(item.updatedAt ?? 0),
              })),
              settings,
              codigoEscaneado: doc.codigoEscaneado ?? null,
          })
        : { kind: "erro", motivo: availability.reason ?? "Agente indisponível" }
    const base = { processandoDesde: null, tentativa: null }
    const set =
        result.kind === "itens"
            ? { ...base, status: "conferencia", propostas: withScannedSingleItem(result.itens, doc.codigoEscaneado ?? null, doc.fotos), semItens: false, erro: null }
            : result.kind === "vazio"
              ? { ...base, status: "rascunho", propostas: [], semItens: true, erro: null }
              : { ...base, status: "erro", propostas: [], semItens: false, erro: PANTRY_MESSAGES.readFailed }
    const updated = await PantrySubmission.updateOne(current, { $set: set, ...bump })
    if (updated.modifiedCount) await notify(userId, submissionId, set.status)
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

type MergePhoto = IPantryPhoto & { origem: "item" | "envio" }

function existingToMergeable(item: IPantryItem): MergeableItem<MergePhoto> & { id: string } {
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
        fotos: (item.fotos ?? []).map((foto) => ({ id: foto.id, key: foto.key, mediaType: foto.mediaType, origem: "item" as const })),
    }
}

function reviewToMergeable(item: ReviewItem, photos: ReadonlyMap<string, IPantrySubmissionPhoto>): MergeableItem<MergePhoto> {
    return {
        nome: item.nome.trim(),
        quantidade: item.quantidade,
        embalagem: item.embalagem,
        conteudoValor: item.conteudoValor,
        conteudoUnidade: item.conteudoUnidade,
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

/**
 * Lista final de fotos do item: as do envio são copiadas para a pasta do item com chaves exclusivas desta tentativa
 * (anotadas em `copied`); só a tentativa confirmada grava as dela no item, e a limpeza de uma tentativa perdida nunca
 * alcança a foto já gravada por outra.
 */
async function settlePhotos(userId: string, itemId: string, fotos: readonly MergePhoto[], copied: string[], token: string): Promise<IPantryPhoto[]> {
    const out: IPantryPhoto[] = []
    for (const foto of fotos) {
        if (foto.origem === "item") {
            out.push({ id: foto.id, key: foto.key, mediaType: foto.mediaType })
            continue
        }
        const key = itemPhotoKey(userId, itemId, foto.id, foto.mediaType, token)
        await copyFile(foto.key, key)
        copied.push(key)
        out.push({ id: foto.id, key, mediaType: foto.mediaType })
    }
    return out
}

const persistable = (dados: MergeableItem<MergePhoto>, fotos: IPantryPhoto[]) => {
    const categorias = uniqueCategories(dados.categorias)
    return {
        nome: dados.nome,
        nomeNormalizado: normalizeName(dados.nome),
        quantidade: dados.quantidade,
        embalagem: dados.embalagem,
        conteudoValor: dados.conteudoValor,
        conteudoUnidade: dados.conteudoUnidade,
        categorias,
        categoriasNormalizadas: categorias.map(normalizeName),
        marca: dados.marca,
        codigoBarras: normalizeBarcode(dados.codigoBarras),
        nutricional: dados.nutricional,
        nutricionalExtra: dados.nutricionalExtra,
        fotos,
    }
}

/** Um item somado mudou entre a leitura e a gravação (ex.: ajuste de quantidade): o plano é refeito. */
class PantryChangedError extends Error {}

const SAVE_ATTEMPTS = 3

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
 * Produto escaneado no envio: o item marcado recebe o código escaneado. A marcação implícita usa as propostas
 * originais e as fotos gravadas, sem inferir vínculo pelo subconjunto editado. Sem marcação: 400 `SCANNED_ITEM_REQUIRED`;
 * chave fora dos itens: 400 `REVIEW_ITEM_UNKNOWN`. Envio sem código escaneado: os itens seguem como vieram.
 */
function withScannedCode(doc: IPantrySubmission, itens: readonly ReviewItem[], escaneado: string | null): readonly ReviewItem[] {
    const codigo = doc.codigoEscaneado ?? null
    if (!codigo) return itens
    const marcada = escaneado ?? implicitScannedKey(toSubmissionDto(doc).propostas, doc.fotos)
    if (!marcada) throw new DomainError(400, PANTRY_MESSAGES.scannedItemRequired, "SCANNED_ITEM_REQUIRED")
    if (!itens.some((item) => item.chave === marcada)) throw new DomainError(400, "O produto escaneado marcado não está entre os itens salvos.", "REVIEW_ITEM_UNKNOWN")
    return itens.map((item) => (item.chave === marcada ? { ...item, codigoBarras: codigo } : item))
}

/**
 * Salva a conferência que a tela mostrou (`id` + `revisao`). Numa única transação: soma pelas regras (`planMerge`) com
 * cada item existente gravado só sobre a versão lida, cria os novos, apaga o envio e registra as fotos dele para
 * exclusão. As fotos usadas são copiadas para a pasta do item ANTES (chaves do item); se a transação falhar, as cópias
 * são descartadas e nada fica gravado, então tentar de novo não soma em dobro. Item alterado no meio: refaz o plano.
 */
export async function saveSubmissionReview(userId: string, input: SubmissionRef & { itens: readonly ReviewItem[]; escaneado?: string | null }): Promise<PantrySaveResultDto> {
    await dbConnect()
    if (!Types.ObjectId.isValid(input.id)) throw submissionChanged()
    const doc = await PantrySubmission.findOne({ _id: oid(input.id), userId: oid(userId) }).lean<IPantrySubmission>()
    if (!doc || doc.revisao !== input.revisao || doc.status !== "conferencia") throw submissionChanged()
    assertProposedKeys(doc, input.itens)
    const itens = withScannedCode(doc, input.itens, input.escaneado ?? null)
    const photos = new Map(doc.fotos.filter((foto) => foto.tipo === "embalagem").map((foto) => [foto.id, foto]))
    const envioKeys = doc.fotos.map((foto) => foto.key)

    for (let attempt = 1; ; attempt += 1) {
        const copied: string[] = []
        const token = randomUUID()
        try {
            const existentes = await loadAllPantryItems(userId)
            const versions = new Map(existentes.map((item) => [String(item._id), item.versao ?? 0]))
            const plan = planMerge(existentes.map(existingToMergeable), itens.map((item) => reviewToMergeable(item, photos)))
            // Soma que estoura o maior número finito não é gravada (o schema só valida cada parcela).
            if ([...plan.criacoes, ...plan.atualizacoes].some((row) => !isStorableQuantity(row.dados.quantidade) || (row.dados.conteudoValor !== null && !isStorableQuantity(row.dados.conteudoValor)))) throw new DomainError(400, "A soma passa do maior valor aceito para a quantidade.", "QUANTITY_OVERFLOW")
            const creations: (ReturnType<typeof persistable> & { _id: Types.ObjectId; userId: Types.ObjectId; versao: number })[] = []
            for (const criacao of plan.criacoes) {
                const _id = new Types.ObjectId()
                creations.push({ _id, userId: oid(userId), versao: 0, ...persistable(criacao.dados, await settlePhotos(userId, String(_id), criacao.dados.fotos, copied, token)) })
            }
            const updates: { id: string; versao: number; dados: ReturnType<typeof persistable> }[] = []
            for (const atualizacao of plan.atualizacoes) {
                updates.push({ id: atualizacao.id, versao: versions.get(atualizacao.id) ?? 0, dados: persistable(atualizacao.dados, await settlePhotos(userId, atualizacao.id, atualizacao.dados.fotos, copied, token)) })
            }
            await withTransaction(async (session) => {
                for (const update of updates) {
                    const versao = update.versao === 0 ? { $in: [0, null] } : update.versao
                    const result = await PantryItem.updateOne({ _id: oid(update.id), userId: oid(userId), versao }, { $set: update.dados, $inc: { versao: 1 } }, { session })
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
            await recordAudit({ userId, entidade: PANTRY_AUDIT_ENTITY, entidadeId: String(doc._id), acao: "SALVAR_DESPENSA", depois: { itensConferidos: itens.length, criados, somados, ...(doc.codigoEscaneado ? { codigoEscaneado: doc.codigoEscaneado } : {}) } })
            return { criados: criados.length, somados: somados.length }
        } catch (error) {
            // Nada foi gravado: as cópias na pasta dos itens não têm referência e vão para a exclusão.
            if (copied.length) {
                await queuePhotoDeletion(userId, copied).catch(() => undefined)
                await flushPhotoDeletionQuietly(copied)
            }
            // Outro salvamento gravou o mesmo código de barras no meio (índice único): o plano é refeito e soma nele.
            if (error instanceof PantryChangedError || isDuplicateKey(error)) {
                if (attempt < SAVE_ATTEMPTS) continue
                throw conflict("A despensa mudou enquanto salvava. Tente de novo.", "PANTRY_CHANGED")
            }
            throw error
        }
    }
}
