import type { ClientSession } from "mongoose"
import { deleteFile } from "@nandobfer/integracoes/storage-s3/server"
import { PantryStorageTrash, type IPantryStorageTrash } from "@/lib/db/models/PantryStorageTrash"
import { loggerFor, logger } from "@/lib/logger"

/**
 * Exclusão das fotos da despensa no Storage em duas etapas: `queuePhotoDeletion` registra as chaves (na mesma
 * transação que remove a referência) e `flushPhotoDeletion` apaga do Storage e só então tira o registro. Falha do
 * Storage deixa a chave registrada para a rotina diária tentar de novo.
 */

export async function queuePhotoDeletion(userId: string, keys: readonly string[], session?: ClientSession): Promise<void> {
    if (!keys.length) return
    await PantryStorageTrash.insertMany(
        keys.map((key) => ({ key, userId, tentativas: 0 })),
        session ? { session } : {},
    )
}

/**
 * Reserva a chave de uma foto ANTES de enviá-la ao Storage: se a gravação da referência nunca acontecer (o banco
 * falhou depois do upload), a chave continua registrada e a rotina a apaga depois de `liberarEm`. Quem grava a referência
 * tira a reserva na MESMA transação (`releasePhotoReservation`), então uma foto referenciada nunca é apagada.
 */
export async function reservePhotoKey(userId: string, key: string, liberarEm: Date): Promise<void> {
    await PantryStorageTrash.insertMany([{ key, userId, tentativas: 0, liberarEm }])
}

export async function releasePhotoReservation(key: string, session?: ClientSession): Promise<void> {
    await PantryStorageTrash.deleteMany({ key }, session ? { session } : {})
}

/**
 * Apaga do Storage as chaves registradas (`keys` restringe; sem ele, todas as liberadas: uma reserva ainda no prazo
 * fica). Devolve quantas ficaram pendentes.
 */
export async function flushPhotoDeletion(keys?: readonly string[], now = new Date()): Promise<{ apagadas: number; pendentes: number }> {
    const found = await PantryStorageTrash.find(keys ? { key: { $in: [...keys] } } : {}).lean<IPantryStorageTrash[]>()
    const rows = keys ? found : found.filter((row) => !row.liberarEm || new Date(row.liberarEm).getTime() <= now.getTime())
    let apagadas = 0
    let pendentes = 0
    for (const row of rows) {
        try {
            await deleteFile(row.key)
            await PantryStorageTrash.deleteMany({ key: row.key })
            apagadas += 1
        } catch (error) {
            pendentes += 1
            await PantryStorageTrash.updateOne({ _id: row._id }, { $inc: { tentativas: 1 } })
            loggerFor({ userId: row.userId }).warn({ err: error instanceof Error ? error.message : String(error) }, "[despensa] Foto não apagada do Storage; fica para a próxima tentativa")
        }
    }
    return { apagadas, pendentes }
}

/** Depois de gravar: tenta apagar agora, sem derrubar a operação (o que falhar fica para a rotina). */
export async function flushPhotoDeletionQuietly(keys: readonly string[]): Promise<void> {
    if (!keys.length) return
    try {
        await flushPhotoDeletion(keys)
    } catch (error) {
        logger.warn({ err: error instanceof Error ? error.message : String(error) }, "[despensa] Limpeza de fotos adiada para a rotina")
    }
}
