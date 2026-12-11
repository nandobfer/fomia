import { randomUUID } from "node:crypto"
import { Types } from "mongoose"
import { DomainError } from "@/lib/api/route"
import { runAfterResponse } from "@/lib/after-response"
import { recordAudit } from "@/lib/audit/record"
import { dbConnect } from "@/lib/db"
import { PantryItem } from "@/lib/db/models/PantryItem"
import { PantrySubmission, type IPantryDeparaReading, type IPantrySubmission } from "@/lib/db/models/PantrySubmission"
import { withTransaction } from "@/lib/db/transaction"
import { PANTRY_MESSAGES } from "../constants"
import type { MergeableItem } from "../merge"
import { normalizeBarcode } from "../normalize"
import { withCover } from "../photos"
import { applyProductReading, combineProductReading } from "../product-reading"
import type { ConcludeDeparaInput, DeparaReadInput } from "../schemas"
import type { DeparaReadingDto, PantryDeparaResultDto, PantrySubmissionDto } from "../types"
import { loadPantryAgentSettings, pantryAgentAvailability } from "./agent-settings"
import { PantryChangedError, SAVE_ATTEMPTS, assertStorable, capPhotos, discardCopies, existingToMergeable, isDuplicateKey, oid, pantryChanged, persistable, quantityOnly, reviewToMergeable, settlePhotos, submissionPhotosOf, versionFilter, type ExistingMergeable, type MergePhoto } from "./item-persist"
import { PANTRY_AUDIT_ENTITY, loadAllPantryItems } from "./items"
import { readPantrySubmission } from "./reader"
import { flushPhotoDeletionQuietly, queuePhotoDeletion } from "./storage-trash"
import { notifySubmission, promptPantryOf, submissionChanged, toSubmissionDto } from "./submissions"

/**
 * Depara da nota fiscal (SOMENTE servidor). A nota foi lida (`linhasNota`) e a pessoa decide, para cada item, qual
 * produto da despensa ele é, cria um produto novo (foto obrigatória, lida como no "Adicionar produto") ou o ignora.
 *
 * - Produto novo: as fotos entram no envio com `itemNota` e a leitura roda em segundo plano, por item, com tentativa
 *   própria (`deparaLeituras`). O código lido de um produto já cadastrado vira vínculo (`existenteId`).
 * - Concluir: numa transação, soma a quantidade da nota em cada produto escolhido (só sobre a `versao` lida) e acrescenta
 *   o nome da nota; cria os produtos novos (nome do rótulo, capa, nome da nota); apaga o envio. Conflito ou E11000:
 *   refaz o plano (até 3 vezes).
 */

const notFound = () => new DomainError(404, "Envio não encontrado.", "NOT_FOUND")

async function loadShown(userId: string, ref: { id: string; revisao: number }): Promise<IPantrySubmission> {
    if (!Types.ObjectId.isValid(ref.id)) throw notFound()
    const doc = await PantrySubmission.findOne({ _id: oid(ref.id), userId: oid(userId) }).lean<IPantrySubmission>()
    if (!doc) throw notFound()
    if ((doc.revisao ?? 0) !== ref.revisao) throw submissionChanged()
    if (doc.modo !== "nota" || doc.status !== "conferencia") throw new DomainError(409, "Este envio não está no depara da nota.", "SUBMISSION_NOT_IN_DEPARA")
    return doc
}

const photosOfLine = (doc: IPantrySubmission, chave: string) => doc.fotos.filter((foto) => foto.itemNota === chave)

/**
 * A leitura pronta do item, só se for a leitura `leituraId` (a que a tela conferiu; outra leitura, mesmo das mesmas
 * fotos, a invalida) e se foi feita sobre as fotos atuais dele (outra foto ou uma removida a invalidam).
 */
function currentReading(dto: PantrySubmissionDto, doc: IPantrySubmission, chave: string, leituraId: string | undefined): DeparaReadingDto | null {
    const reading = dto.deparaLeituras.find((row) => row.chave === chave && row.status === "pronto")
    if (!reading?.item || !leituraId || reading.id !== leituraId) return null
    const ids = photosOfLine(doc, chave).map((foto) => foto.id)
    const lidas = new Set(reading.fotos)
    return lidas.size === ids.length && ids.every((id) => lidas.has(id)) ? reading : null
}
const readingStale = () => new DomainError(409, PANTRY_MESSAGES.deparaReadingStale, "DEPARA_READING_STALE")
const readingMismatch = () => new DomainError(409, PANTRY_MESSAGES.deparaReadingMismatch, "DEPARA_READING_MISMATCH")
const withReading = (doc: IPantrySubmission, reading: IPantryDeparaReading) => [...(doc.deparaLeituras ?? []).filter((row) => row.chave !== reading.chave), reading]

/** Pede a leitura do produto novo de um item da nota (202): precisa de ao menos uma foto do item. */
export async function startDeparaReading(userId: string, input: DeparaReadInput, now = new Date()): Promise<PantrySubmissionDto> {
    await dbConnect()
    const doc = await loadShown(userId, input)
    if (!(doc.linhasNota ?? []).some((linha) => linha.chave === input.chave)) throw new DomainError(404, "Item da nota não encontrado.", "NOT_FOUND")
    if (!photosOfLine(doc, input.chave).length) throw new DomainError(400, PANTRY_MESSAGES.deparaPhotoRequired, "DEPARA_PHOTO_REQUIRED")
    if ((doc.deparaLeituras ?? []).some((row) => row.chave === input.chave && row.status === "processando")) throw new DomainError(409, "Aguarde a leitura deste produto terminar.", "SUBMISSION_PROCESSING")
    const { settings } = await loadPantryAgentSettings()
    if (!(await pantryAgentAvailability(settings)).available) throw new DomainError(409, PANTRY_MESSAGES.agentUnavailable, "PANTRY_AGENT_UNAVAILABLE")
    const tentativa = randomUUID()
    const reading: IPantryDeparaReading = { chave: input.chave, status: "processando", tentativa, processandoDesde: now, item: null, existenteId: null, fotos: [], id: tentativa }
    const updated = await PantrySubmission.findOneAndUpdate({ _id: doc._id, userId: oid(userId), revisao: input.revisao, status: "conferencia" }, { $set: { deparaLeituras: withReading(doc, reading) }, $inc: { revisao: 1 } }, { new: true }).lean<IPantrySubmission>()
    if (!updated) throw submissionChanged()
    runAfterResponse("despensa-ler-produto-da-nota", () => processDeparaReading(userId, String(doc._id), input.chave, tentativa))
    return toSubmissionDto(updated)
}

/**
 * Leitura em segundo plano do produto novo de um item da nota. Só grava se a leitura do item ainda for esta tentativa
 * (relê o envio e grava sobre a revisão lida, até 3 vezes). O nome vem do rótulo e a quantidade, da nota.
 */
export async function processDeparaReading(userId: string, submissionId: string, chave: string, tentativa: string): Promise<void> {
    await dbConnect()
    const isCurrent = (doc: IPantrySubmission | null) => Boolean(doc && doc.status === "conferencia" && (doc.deparaLeituras ?? []).some((row) => row.chave === chave && row.status === "processando" && row.tentativa === tentativa))
    const filter = { _id: oid(submissionId), userId: oid(userId) }
    const first = await PantrySubmission.findOne(filter).lean<IPantrySubmission>()
    if (!first || !isCurrent(first)) return
    const linha = toSubmissionDto(first).linhasNota.find((row) => row.chave === chave)
    const fotos = photosOfLine(first, chave)
    const [{ settings }, despensa] = await Promise.all([loadPantryAgentSettings(), loadAllPantryItems(userId)])
    const availability = await pantryAgentAvailability(settings)
    const result: Awaited<ReturnType<typeof readPantrySubmission>> = availability.available && linha
        ? await readPantrySubmission({ userId, submissionId, texto: "", fotos, despensa: promptPantryOf(despensa), settings, modo: "produto", descricaoNota: linha.descricao })
        : { kind: "erro", motivo: "Agente indisponível" }
    // As fotos lidas ficam na leitura: se as fotos do item mudarem depois, o resultado deixa de valer (concluir recusa).
    const fotosLidas = fotos.map((foto) => foto.id)
    const closed = { chave, tentativa: null, processandoDesde: null, fotos: fotosLidas, id: tentativa }
    let next: IPantryDeparaReading
    const reading = linha ? combineProductReading({ codigosDasFotos: fotos.map((foto) => foto.codigos ?? []), itens: result.kind === "itens" ? result.itens : [], fotos: fotosLidas, newKey: () => randomUUID() }) : null
    // Nenhuma leitura bloqueia a outra: com a IA falhando, o código lido no aparelho ainda vale; sem código, erro.
    if (!linha || !reading?.item) next = { ...closed, status: result.kind === "erro" || !linha ? "erro" : "vazio", item: null, existenteId: null }
    else {
        // A quantidade vem da nota (fonte de verdade); o nome, do rótulo.
        const item = { ...reading.item, chave, quantidade: linha.item.quantidade }
        const existente = reading.codigo && !reading.codigosDivergentes ? despensa.find((row) => normalizeBarcode(row.codigoBarras) === reading.codigo) : undefined
        next = { ...closed, status: "pronto", item: item as unknown as Record<string, unknown>, existenteId: existente ? String(existente._id) : null }
    }
    for (let attempt = 1; attempt <= SAVE_ATTEMPTS; attempt += 1) {
        const doc = attempt === 1 ? first : await PantrySubmission.findOne(filter).lean<IPantrySubmission>()
        if (!doc || !isCurrent(doc)) return
        const updated = await PantrySubmission.updateOne({ ...filter, revisao: doc.revisao, status: "conferencia" }, { $set: { deparaLeituras: withReading(doc, next) }, $inc: { revisao: 1 } })
        if (updated.modifiedCount) {
            await notifySubmission(userId, { id: submissionId, status: "conferencia" })
            return
        }
    }
}

type Working = ExistingMergeable & { tocado: boolean }

/**
 * Conclui o depara que a tela mostrou: cada item da nota exatamente uma vez e decidido (vínculo, novo ou ignorar).
 * Ver as regras no topo do módulo. Produto escolhido que não está mais na despensa: 404.
 */
export async function concludeDepara(userId: string, input: ConcludeDeparaInput): Promise<PantryDeparaResultDto> {
    await dbConnect()
    const doc = await loadShown(userId, input)
    const dto = toSubmissionDto(doc)
    const linhas = dto.linhasNota
    const decisions = new Map<string, ConcludeDeparaInput["linhas"][number]["destino"]>()
    for (const row of input.linhas) {
        if (decisions.has(row.chave) || !linhas.some((linha) => linha.chave === row.chave)) throw new DomainError(400, "Cada item da nota entra uma vez.", "DEPARA_ITEM_UNKNOWN")
        decisions.set(row.chave, row.destino)
    }
    if (decisions.size !== linhas.length) throw new DomainError(400, PANTRY_MESSAGES.deparaIncomplete, "DEPARA_INCOMPLETE")
    for (const linha of linhas) {
        const destino = decisions.get(linha.chave)
        if (destino?.tipo === "novo" && !photosOfLine(doc, linha.chave).length) throw new DomainError(400, PANTRY_MESSAGES.deparaPhotoRequired, "DEPARA_PHOTO_REQUIRED")
        // O produto novo (ou o vínculo vindo da leitura) só vale da leitura atual, feita das fotos atuais: senão o rótulo
        // é de outra foto ou de uma leitura substituída (por exemplo, em outra aba).
        const leituraId = destino?.tipo === "novo" || destino?.tipo === "existente" ? destino.leituraId : undefined
        if ((destino?.tipo === "novo" || leituraId) && !currentReading(dto, doc, linha.chave, leituraId)) throw readingStale()
        // O vínculo da leitura só vai para o produto que ela identificou pelo código (nunca para outro escolhido).
        if (destino?.tipo === "existente" && leituraId && currentReading(dto, doc, linha.chave, leituraId)?.existenteId !== destino.id) throw readingMismatch()
    }
    const photos = new Map(doc.fotos.filter((foto) => foto.itemNota).map((foto) => [foto.id, foto]))
    const envioKeys = doc.fotos.map((foto) => foto.key)

    for (let attempt = 1; ; attempt += 1) {
        const copied: string[] = []
        const token = randomUUID()
        try {
            const existentes = (await loadAllPantryItems(userId)).map(existingToMergeable)
            const byId = new Map<string, Working>(existentes.map((item) => [item.id, { ...item, tocado: false }]))
            const byCode = (codigo: string | null) => (codigo ? [...byId.values()].find((item) => normalizeBarcode(item.codigoBarras) === codigo) : undefined)
            const creations: MergeableItem<MergePhoto>[] = []
            let vinculados = 0
            let ignorados = 0
            let fotosDescartadas = 0
            const applyTo = (target: Working, options: Parameters<typeof applyProductReading<MergePhoto>>[1]) => {
                const applied = applyProductReading<MergePhoto>(target, options)
                fotosDescartadas += applied.descartadas
                byId.set(target.id, { ...target, ...applied.dados, tocado: true })
            }
            for (const linha of linhas) {
                const destino = decisions.get(linha.chave)!
                if (destino.tipo === "ignorar") {
                    ignorados += 1
                    continue
                }
                if (destino.tipo === "existente") {
                    const target = byId.get(destino.id)
                    if (!target) throw new DomainError(404, PANTRY_MESSAGES.deparaProductGone, "PRODUCT_NOT_FOUND")
                    // Vínculo vindo da leitura das fotos (código já cadastrado): o rótulo lido e as fotos entram, pela mesma
                    // regra do produto novo cujo código já existe. Escolhido no seletor: só soma e guarda o nome da nota.
                    const leitura = destino.leituraId ? currentReading(dto, doc, linha.chave, destino.leituraId)?.item : null
                    // O produto precisa continuar com o código lido (trocado no meio: o rótulo seria de outro produto).
                    if (leitura && (!normalizeBarcode(target.codigoBarras) || normalizeBarcode(target.codigoBarras) !== normalizeBarcode(leitura.codigoBarras))) throw readingMismatch()
                    const lineIds = photosOfLine(doc, linha.chave).map((foto) => foto.id)
                    const novas = leitura ? submissionPhotosOf([...new Set([...leitura.fotos.filter((id) => lineIds.includes(id)), ...lineIds])], photos) : []
                    applyTo(target, { entrada: quantityOnly(linha.item, destino.quantidade), rotulo: leitura ?? null, fotos: novas, nomeNota: linha.descricao })
                    vinculados += 1
                    continue
                }
                // Produto novo: todas as fotos do item (as que a leitura apontou primeiro); o nome da nota fica guardado.
                const lineIds = photosOfLine(doc, linha.chave).map((foto) => foto.id)
                const item = { ...destino.item, fotos: [...new Set([...destino.item.fotos.filter((id) => lineIds.includes(id)), ...lineIds])] }
                const codigo = normalizeBarcode(item.codigoBarras)
                const novas = submissionPhotosOf(item.fotos, photos)
                const existing = byCode(codigo)
                if (existing) {
                    // O código já é de um produto (cadastrado antes ou em outra aba): vira vínculo, com os dados do rótulo.
                    applyTo(existing, { entrada: { ...reviewToMergeable(item, photos), fotos: [] }, rotulo: item, fotos: novas, nomeNota: linha.descricao })
                    vinculados += 1
                    continue
                }
                const twin = codigo ? creations.find((row) => normalizeBarcode(row.codigoBarras) === codigo) : undefined
                if (twin) {
                    const applied = applyProductReading<MergePhoto>(twin, { entrada: { ...reviewToMergeable(item, photos), fotos: [] }, rotulo: null, fotos: novas, nomeNota: linha.descricao })
                    fotosDescartadas += applied.descartadas
                    Object.assign(twin, applied.dados)
                    continue
                }
                const capped = capPhotos(withCover(novas))
                fotosDescartadas += capped.descartadas
                creations.push({ ...reviewToMergeable(item, photos), fotos: capped.fotos, nomesNota: [linha.descricao] })
            }
            const touched = [...byId.values()].filter((item) => item.tocado)
            assertStorable([...touched, ...creations])
            const updates: { id: string; versao: number; dados: ReturnType<typeof persistable> }[] = []
            for (const item of touched) updates.push({ id: item.id, versao: item.versao, dados: persistable(item, await settlePhotos(userId, item.id, item.fotos, copied, token)) })
            const inserts: (ReturnType<typeof persistable> & { _id: Types.ObjectId; userId: Types.ObjectId; versao: number })[] = []
            for (const criacao of creations) {
                const _id = new Types.ObjectId()
                inserts.push({ _id, userId: oid(userId), versao: 0, ...persistable(criacao, await settlePhotos(userId, String(_id), criacao.fotos, copied, token)) })
            }
            await withTransaction(async (session) => {
                for (const update of updates) {
                    const result = await PantryItem.updateOne({ _id: oid(update.id), userId: oid(userId), versao: versionFilter(update.versao) }, { $set: update.dados, $inc: { versao: 1 } }, { session })
                    if (!result.matchedCount) throw new PantryChangedError()
                }
                if (inserts.length) await PantryItem.insertMany(inserts, { session })
                const removed = await PantrySubmission.deleteOne({ _id: doc._id, userId: oid(userId), revisao: input.revisao, status: "conferencia" }, { session })
                if (!removed.deletedCount) throw submissionChanged()
                await queuePhotoDeletion(userId, envioKeys, session)
            })
            await flushPhotoDeletionQuietly(envioKeys)
            const result = { vinculados, criados: inserts.length, ignorados, fotosDescartadas }
            await recordAudit({ userId, entidade: PANTRY_AUDIT_ENTITY, entidadeId: String(doc._id), acao: "CONCLUIR_NOTA_DESPENSA", depois: { linhas: linhas.length, ...result, somados: updates.map((row) => row.id), criadosIds: inserts.map((row) => String(row._id)) } })
            return result
        } catch (error) {
            await discardCopies(userId, copied)
            if (error instanceof PantryChangedError || isDuplicateKey(error)) {
                if (attempt < SAVE_ATTEMPTS) continue
                throw pantryChanged()
            }
            throw error
        }
    }
}
