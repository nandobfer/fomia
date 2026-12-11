import { dbConnect } from "@/lib/db"
import { PantrySubmission, type IPantrySubmission } from "@/lib/db/models/PantrySubmission"
import { withTransaction } from "@/lib/db/transaction"
import { PANTRY_SUBMISSION_TTL_MS } from "../constants"
import { reconcileStaleDeparaReadings, reconcileStalePantrySubmissions } from "./reconcile"
import { flushPhotoDeletion, queuePhotoDeletion } from "./storage-trash"

/**
 * Rotina diária `despensa-limpar-envios`: leituras paradas viram erro, envios abandonados (rascunho, conferência ou
 * erro sem mudança há mais de 7 dias) são descartados e as fotos registradas para exclusão (inclusive as que o
 * Storage recusou antes) são apagadas de novo.
 */
export async function cleanupPantrySubmissions(now = new Date()): Promise<{ descartados: number; parados: number; fotosApagadas: number; fotosPendentes: number }> {
    await dbConnect()
    const parados = (await reconcileStalePantrySubmissions(now)) + (await reconcileStaleDeparaReadings(now))
    const old = await PantrySubmission.find({ status: { $in: ["rascunho", "conferencia", "erro"] }, updatedAt: { $lt: new Date(now.getTime() - PANTRY_SUBMISSION_TTL_MS) } }).lean<IPantrySubmission[]>()
    let descartados = 0
    for (const doc of old) {
        const removed = await withTransaction(async (session) => {
            const result = await PantrySubmission.deleteOne({ _id: doc._id, revisao: doc.revisao }, { session })
            if (result.deletedCount)
                await queuePhotoDeletion(
                    String(doc.userId),
                    doc.fotos.map((foto) => foto.key),
                    session,
                )
            return result.deletedCount > 0
        })
        if (removed) descartados += 1
    }
    const fotos = await flushPhotoDeletion(undefined, now)
    return { descartados, parados, fotosApagadas: fotos.apagadas, fotosPendentes: fotos.pendentes }
}
