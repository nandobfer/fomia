import { randomUUID } from "node:crypto"
import { Types } from "mongoose"
import { recordAudit } from "@/lib/audit/record"
import { PantryItem, type IPantryItem } from "@/lib/db/models/PantryItem"
import { dbConnect } from "@/lib/db"
import { PantrySaveReceipt, type IPantrySaveReceipt } from "@/lib/db/models/PantrySaveReceipt"
import { PantrySubmission, type IPantrySubmission } from "@/lib/db/models/PantrySubmission"
import { withTransaction } from "@/lib/db/transaction"
import { loggerFor } from "@/lib/logger"
import { normalizeBarcode } from "../normalize"
import { applyProductReading, type ProductReading } from "../product-reading"
import type { PantrySubmissionEventDto } from "../types"
import { PANTRY_AUDIT_ENTITY } from "./items"
import { PantryChangedError, SAVE_ATTEMPTS, assertStorable, discardCopies, existingToMergeable, isDuplicateKey, oid, persistable, reviewToMergeable, settlePhotos, submissionPhotosOf, versionFilter } from "./item-persist"
import { flushPhotoDeletionQuietly, queuePhotoDeletion } from "./storage-trash"

/**
 * "Adicionar produto" com o código de barras de um produto já cadastrado: grava DIRETO, sem conferência (SOMENTE
 * servidor). Soma as embalagens lidas (1, salvo o texto dizer outra), sobrescreve os dados do rótulo que a foto trouxe e
 * acrescenta as fotos (até o teto, sem trocar a capa). Numa transação: o item só sobre a `versao` lida e o envio só se
 * ainda estiver nesta leitura (`tentativa`); as cópias das fotos são feitas antes e descartadas se nada for gravado.
 */

export type DirectSaveResult = { kind: "gravado"; itemId: string; embalagens: number; fotosDescartadas: number } | { kind: "conferencia" } | { kind: "descartado" }

/** O envio saiu desta leitura (cancelado, expirado ou lido de novo): nada é gravado. */
class SubmissionGoneError extends Error {}

export async function saveProductDirect(input: { userId: string; doc: IPantrySubmission; itemId: string; reading: ProductReading }): Promise<DirectSaveResult> {
    const { userId, doc, itemId, reading } = input
    const item = reading.item
    if (!item || !reading.codigo) return { kind: "conferencia" }
    const photos = new Map(doc.fotos.filter((foto) => foto.tipo === "embalagem" && !foto.itemNota).map((foto) => [foto.id, foto]))
    const envioKeys = doc.fotos.map((foto) => foto.key)
    const tentativa = doc.tentativa
    for (let attempt = 1; attempt <= SAVE_ATTEMPTS; attempt += 1) {
        const copied: string[] = []
        const token = randomUUID()
        try {
            const row = await PantryItem.findOne({ _id: oid(itemId), userId: oid(userId) }).lean<IPantryItem>()
            // O produto saiu ou trocou de código no meio: vira produto novo, pela conferência.
            if (!row || normalizeBarcode(row.codigoBarras) !== reading.codigo) return { kind: "conferencia" }
            const existente = existingToMergeable(row)
            const entrada = { ...reviewToMergeable(item, photos), fotos: [] }
            const applied = applyProductReading(existente, { entrada, rotulo: reading.rotulo ? item : null, fotos: submissionPhotosOf(item.fotos, photos) })
            assertStorable([applied.dados])
            const fotos = await settlePhotos(userId, itemId, applied.dados.fotos, copied, token)
            const dados = persistable(applied.dados, fotos)
            await withTransaction(async (session) => {
                const updated = await PantryItem.updateOne({ _id: oid(itemId), userId: oid(userId), versao: versionFilter(existente.versao) }, { $set: dados, $inc: { versao: 1 } }, { session })
                if (!updated.matchedCount) throw new PantryChangedError()
                const removed = await PantrySubmission.deleteOne({ _id: doc._id, userId: oid(userId), status: "processando", tentativa }, { session })
                if (!removed.deletedCount) throw new SubmissionGoneError()
                await queuePhotoDeletion(userId, envioKeys, session)
                // A confirmação consultável sem Pusher (o envio some): produto, embalagens e fotos de fora.
                await PantrySaveReceipt.insertMany([{ userId: oid(userId), envioId: String(doc._id), itemId, embalagens: item.quantidade, fotosDescartadas: applied.descartadas, createdAt: new Date() }], { session })
            })
            await flushPhotoDeletionQuietly(envioKeys)
            await recordAudit({
                userId,
                entidade: PANTRY_AUDIT_ENTITY,
                entidadeId: itemId,
                acao: "ATUALIZAR_PRODUTO_DESPENSA",
                antes: { quantidade: existente.quantidade, embalagem: existente.embalagem, conteudoValor: existente.conteudoValor, conteudoUnidade: existente.conteudoUnidade, fotos: existente.fotos.length },
                depois: { quantidade: dados.quantidade, embalagem: dados.embalagem, conteudoValor: dados.conteudoValor, conteudoUnidade: dados.conteudoUnidade, fotos: dados.fotos.length, embalagensAdicionadas: item.quantidade, camposDoRotulo: applied.alterados, fotosDescartadas: applied.descartadas, envioId: String(doc._id) },
            })
            return { kind: "gravado", itemId, embalagens: item.quantidade, fotosDescartadas: applied.descartadas }
        } catch (error) {
            await discardCopies(userId, copied)
            if (error instanceof SubmissionGoneError) return { kind: "descartado" }
            if (error instanceof PantryChangedError || isDuplicateKey(error)) continue
            // Soma que estoura ou falha inesperada: a pessoa confere (o salvar da conferência repete as validações).
            loggerFor({ userId }).warn({ err: error instanceof Error ? error.message : String(error), submissionId: String(doc._id) }, "[despensa] Gravação direta do produto falhou; segue para a conferência")
            return { kind: "conferencia" }
        }
    }
    return { kind: "conferencia" }
}

/** Confirmação do gravado direto daquele envio, da própria pessoa; `null` sem ela (outra pessoa, expirada, id inválido). */
export async function getSaveReceipt(userId: string, envioId: string): Promise<PantrySubmissionEventDto | null> {
    if (!envioId || !Types.ObjectId.isValid(envioId)) return null
    await dbConnect()
    const row = await PantrySaveReceipt.findOne({ userId: oid(userId), envioId }).lean<IPantrySaveReceipt>()
    return row ? { id: envioId, status: "gravado", itemId: row.itemId, embalagens: row.embalagens, fotosDescartadas: row.fotosDescartadas } : null
}
