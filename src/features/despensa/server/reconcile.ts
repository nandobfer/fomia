import { PantrySubmission } from "@/lib/db/models/PantrySubmission"
import { PANTRY_MESSAGES, PANTRY_PROCESSING_TIMEOUT_MS } from "../constants"

/** Limite do `processando`: começou antes disso, a leitura morreu (processo reiniciado ou travado). */
export const staleProcessingBefore = (now: Date) => new Date(now.getTime() - PANTRY_PROCESSING_TIMEOUT_MS)

/**
 * Envios parados em `processando` por mais de 15 min viram `erro` ("Tentar novamente" disponível). Roda na subida do
 * processo, na leitura do envio e na rotina diária; `userId` restringe a uma pessoa.
 */
export async function reconcileStalePantrySubmissions(now = new Date(), userId?: string): Promise<number> {
    const result = await PantrySubmission.updateMany(
        { ...(userId ? { userId } : {}), status: "processando", processandoDesde: { $lt: staleProcessingBefore(now) } },
        // A tentativa expirada deixa de valer: se ela ainda terminar, não grava (`processSubmission` confere a tentativa).
        { $set: { status: "erro", erro: PANTRY_MESSAGES.readFailed, processandoDesde: null, tentativa: null }, $inc: { revisao: 1 } },
    )
    return result.modifiedCount
}
