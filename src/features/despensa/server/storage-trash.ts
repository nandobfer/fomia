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

/** Apaga do Storage as chaves registradas (`keys` restringe; sem ele, todas). Devolve quantas ficaram pendentes. */
export async function flushPhotoDeletion(keys?: readonly string[]): Promise<{ apagadas: number; pendentes: number }> {
    const rows = await PantryStorageTrash.find(keys ? { key: { $in: [...keys] } } : {}).lean<IPantryStorageTrash[]>()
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
