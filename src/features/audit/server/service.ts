import { Types } from "mongoose"
import { dbConnect } from "@/lib/db"
import { AuditLog } from "@/lib/db/models/AuditLog"
import { User, type IUser } from "@/lib/db/models/User"
import type { AuditQuery } from "../schemas"
import type { AuditPageDto } from "../types"

/** Auditoria, da mais nova para a mais antiga, paginada por cursor (`_id`), com o nome de quem fez. */
export async function listAudit(query: AuditQuery): Promise<AuditPageDto> {
    await dbConnect()
    const filter: Record<string, unknown> = {}
    if (query.entidade) filter.entidade = query.entidade
    if (query.acao) filter.acao = query.acao
    if (query.userId) filter.userId = query.userId
    if (query.cursor) filter._id = { $lt: new Types.ObjectId(query.cursor) }
    const rows = await AuditLog.find(filter).sort({ _id: -1 }).limit(query.limit + 1).lean()
    const page = rows.slice(0, query.limit)
    const userIds = [...new Set(page.map((row) => row.userId))].filter((id) => Types.ObjectId.isValid(id))
    const users = userIds.length ? await User.find({ _id: { $in: userIds } }).select({ nome: 1 }).lean<IUser[]>() : []
    const names = new Map(users.map((user) => [String(user._id), user.nome]))
    return {
        items: page.map((row) => ({
            id: String(row._id),
            timestamp: new Date(row.timestamp).toISOString(),
            userId: row.userId,
            userName: names.get(row.userId) ?? null,
            entidade: row.entidade,
            entidadeId: row.entidadeId,
            acao: row.acao,
            antes: row.dadosAnteriores ?? null,
            depois: row.dadosNovos ?? null,
        })),
        nextCursor: rows.length > query.limit ? String(page[page.length - 1]!._id) : null,
    }
}
