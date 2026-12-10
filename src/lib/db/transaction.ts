import type mongoose from "mongoose"
import type { ClientSession } from "mongoose"
import { connectMongo } from "./connection"
import { dbConnect } from "./index"

async function runTransaction<T>(conn: typeof mongoose, work: (session: ClientSession) => Promise<T>): Promise<T> {
    const session = await conn.startSession()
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

/**
 * Executa `work` numa transação do MongoDB (o banco compartilhado é um replica set). Tudo o que `work` grava com a
 * `session` entra junto ou nada entra. Em conflito transitório o driver repete `work`: efeitos fora do banco (Storage,
 * Pusher) ficam fora dela.
 */
export async function withTransaction<T>(work: (session: ClientSession) => Promise<T>): Promise<T> {
    return runTransaction(await dbConnect(), work)
}

/**
 * O mesmo, para as migrações da subida: elas rodam DENTRO do `dbConnect()` (que espera as migrações), então usam a
 * conexão direto para não esperarem a si mesmas.
 */
export async function withMigrationTransaction<T>(work: (session: ClientSession) => Promise<T>): Promise<T> {
    return runTransaction(await connectMongo(), work)
}
