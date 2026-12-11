import { PantrySubmission, type IPantryDeparaReading, type IPantrySubmission } from "@/lib/db/models/PantrySubmission"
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

/**
 * Leituras do produto novo de um item da nota (depara) paradas em `processando` por mais de 15 min viram `erro` (a
 * pessoa lê de novo). Cada envio só muda sobre a revisão lida; a tentativa expirada deixa de valer.
 */
export async function reconcileStaleDeparaReadings(now = new Date(), userId?: string): Promise<number> {
    const before = staleProcessingBefore(now)
    const isStale = (row: IPantryDeparaReading) => row.status === "processando" && (!row.processandoDesde || new Date(row.processandoDesde).getTime() < before.getTime())
    const docs = await PantrySubmission.find({ ...(userId ? { userId } : {}), status: "conferencia", modo: "nota" }).lean<IPantrySubmission[]>()
    let changed = 0
    for (const doc of docs) {
        const leituras = doc.deparaLeituras ?? []
        if (!leituras.some(isStale)) continue
        const next = leituras.map((row) => (isStale(row) ? { ...row, status: "erro" as const, tentativa: null, processandoDesde: null, fotos: [] } : row))
        const result = await PantrySubmission.updateOne({ _id: doc._id, revisao: doc.revisao }, { $set: { deparaLeituras: next }, $inc: { revisao: 1 } })
        changed += result.modifiedCount
    }
    return changed
}
