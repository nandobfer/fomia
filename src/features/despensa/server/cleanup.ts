import { dbConnect } from "@/lib/db"
import { PantrySubmission, type IPantrySubmission } from "@/lib/db/models/PantrySubmission"
import { PANTRY_SUBMISSION_TTL_MS } from "../constants"
import { deleteStoredPhotos } from "./items"
import { reconcileStalePantrySubmissions } from "./reconcile"

/**
 * Rotina diária `despensa-limpar-envios`: leituras paradas viram erro e envios abandonados (rascunho, conferência ou
 * erro sem mudança há mais de 7 dias) são descartados com as fotos.
 */
export async function cleanupPantrySubmissions(now = new Date()): Promise<{ descartados: number; parados: number }> {
    await dbConnect()
    const parados = await reconcileStalePantrySubmissions(now)
    const old = await PantrySubmission.find({ status: { $in: ["rascunho", "conferencia", "erro"] }, updatedAt: { $lt: new Date(now.getTime() - PANTRY_SUBMISSION_TTL_MS) } }).lean<IPantrySubmission[]>()
    let descartados = 0
    for (const doc of old) {
        const removed = await PantrySubmission.deleteOne({ _id: doc._id, updatedAt: doc.updatedAt })
        if (!removed.deletedCount) continue
        descartados += 1
        await deleteStoredPhotos(
            String(doc.userId),
            doc.fotos.map((foto) => foto.key),
        )
    }
    return { descartados, parados }
}
