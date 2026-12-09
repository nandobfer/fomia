import type { ClientSession } from "mongoose"
import { dbConnect } from "./index"

/**
 * Executa `work` numa transação do MongoDB (o banco compartilhado é um replica set). Tudo o que `work` grava com a
 * `session` entra junto ou nada entra. Em conflito transitório o driver repete `work`: efeitos fora do banco (Storage,
 * Pusher) ficam fora dela.
 */
export async function withTransaction<T>(work: (session: ClientSession) => Promise<T>): Promise<T> {
    const mongoose = await dbConnect()
    const session = await mongoose.startSession()
    try {
        let result: T | undefined
        await session.withTransaction(async () => {
            result = await work(session)
        })
        return result as T
    } finally {
        await session.endSession()
    }
}
