import { Types } from "mongoose"
import { dbConnect } from "@/lib/db"
import { AuditLog } from "@/lib/db/models/AuditLog"
import { User, type IUser } from "@/lib/db/models/User"
import type { AuditQuery } from "../schemas"
import type { AuditPageDto } from "../types"

/**
 * Cursor da página: `<timestamp em ms>_<_id>` do último evento mostrado. A ordem é pelo `timestamp` (o que a tela
 * mostra), com o `_id` só como desempate: eventos com `_id` que não segue o tempo (ex.: o id derivado da chave das
 * auditorias publicadas depois, `auditIdOf`) ficam na posição da data deles e nenhuma página pula ou repete evento.
 */
export const encodeAuditCursor = (row: { timestamp: Date | string; _id: unknown }) => `${new Date(row.timestamp).getTime()}_${String(row._id)}`

/** Cursor do formato antigo: só o `_id` (24 hex), da sequência que uma aba aberta antes do cursor composto começou. */
const isLegacyCursor = (cursor: string) => !cursor.includes("_")

export function decodeAuditCursor(cursor: string): { timestamp: Date; id: Types.ObjectId } {
    const [ms, id] = cursor.split("_")
    return { timestamp: new Date(Number(ms)), id: new Types.ObjectId(id) }
}

/**
 * Auditoria, da mais nova para a mais antiga (`timestamp`, depois `_id`), paginada por cursor, com o nome de quem fez.
 * Uma sequência começada com o cursor antigo (só o `_id`, aba aberta antes do deploy) continua na ordem em que começou
 * (`_id`, com o próximo cursor também só com o `_id`): trocar de ordem no meio repetiria ou pularia eventos.
 */
export async function listAudit(query: AuditQuery): Promise<AuditPageDto> {
    await dbConnect()
    const filter: Record<string, unknown> = {}
    if (query.entidade) filter.entidade = query.entidade
    if (query.acao) filter.acao = query.acao
    if (query.userId) filter.userId = query.userId
    const legacy = query.cursor !== undefined && isLegacyCursor(query.cursor)
    if (query.cursor && legacy) filter._id = { $lt: new Types.ObjectId(query.cursor) }
    else if (query.cursor) {
        const after = decodeAuditCursor(query.cursor)
        filter.$or = [{ timestamp: { $lt: after.timestamp } }, { timestamp: after.timestamp, _id: { $lt: after.id } }]
    }
    const rows = await AuditLog.find(filter)
        .sort(legacy ? { _id: -1 } : { timestamp: -1, _id: -1 })
        .limit(query.limit + 1)
        .lean()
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
        nextCursor: rows.length > query.limit ? (legacy ? String(page[page.length - 1]!._id) : encodeAuditCursor(page[page.length - 1]!)) : null,
    }
}
