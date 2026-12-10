import { Types } from "mongoose"
import { DomainError } from "@/lib/api/route"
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

export const AUDIT_CURSOR_GONE_MESSAGE = "A lista de auditoria mudou. Recarregue a página para continuar."

/**
 * Posição do cursor. O formato antigo (só o `_id`, de uma aba aberta antes do cursor composto) é completado com o
 * `timestamp` do próprio evento; se ele não existe mais (a coleção é capped e descarta os mais antigos), 409 com a
 * orientação de recarregar.
 */
export async function decodeAuditCursor(cursor: string): Promise<{ timestamp: Date; id: Types.ObjectId }> {
    if (!cursor.includes("_")) {
        const id = new Types.ObjectId(cursor)
        const row = await AuditLog.findOne({ _id: id }).select({ timestamp: 1 }).lean<{ timestamp: Date }>()
        if (!row) throw new DomainError(409, AUDIT_CURSOR_GONE_MESSAGE, "AUDIT_CURSOR_GONE")
        return { timestamp: new Date(row.timestamp), id }
    }
    const [ms, id] = cursor.split("_")
    return { timestamp: new Date(Number(ms)), id: new Types.ObjectId(id) }
}

/** Auditoria, da mais nova para a mais antiga (`timestamp`, depois `_id`), paginada por cursor, com o nome de quem fez. */
export async function listAudit(query: AuditQuery): Promise<AuditPageDto> {
    await dbConnect()
    const filter: Record<string, unknown> = {}
    if (query.entidade) filter.entidade = query.entidade
    if (query.acao) filter.acao = query.acao
    if (query.userId) filter.userId = query.userId
    if (query.cursor) {
        const after = await decodeAuditCursor(query.cursor)
        filter.$or = [{ timestamp: { $lt: after.timestamp } }, { timestamp: after.timestamp, _id: { $lt: after.id } }]
    }
    const rows = await AuditLog.find(filter).sort({ timestamp: -1, _id: -1 }).limit(query.limit + 1).lean()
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
        nextCursor: rows.length > query.limit ? encodeAuditCursor(page[page.length - 1]!) : null,
    }
}
