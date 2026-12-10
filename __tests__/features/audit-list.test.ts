import { beforeEach, describe, expect, it, vi } from "vitest"
import { Types } from "mongoose"
import { auditQuerySchema } from "@/features/audit/schemas"

/**
 * Listagem da auditoria: ordem pelo `timestamp` (o que a tela mostra) com o `_id` de desempate e cursor com os dois.
 * As auditorias publicadas depois (migrações) têm `_id` derivado da chave, que não segue o tempo.
 */

type Row = { _id: Types.ObjectId; timestamp: Date; userId: string; entidade: string; entidadeId: string; acao: string }
const rows: Row[] = []

const cmpId = (a: Types.ObjectId, b: Types.ObjectId) => String(a).localeCompare(String(b))
function matches(row: Row, filter: Record<string, unknown>): boolean {
    return Object.entries(filter).every(([key, value]) => {
        if (key === "$or") return (value as Record<string, unknown>[]).some((part) => matches(row, part))
        const actual = row[key as keyof Row]
        if (value && typeof value === "object" && "$lt" in value) {
            const limit = (value as { $lt: unknown }).$lt
            return limit instanceof Date ? (actual as Date).getTime() < limit.getTime() : cmpId(actual as Types.ObjectId, limit as Types.ObjectId) < 0
        }
        if (value instanceof Date) return (actual as Date).getTime() === value.getTime()
        return actual === value
    })
}

const AuditLog = {
    findOne: vi.fn((filter: { _id: Types.ObjectId }) => ({
        select: () => ({ lean: async () => rows.find((row) => String(row._id) === String(filter._id)) ?? null }),
    })),
    find: vi.fn((filter: Record<string, unknown>) => ({
        sort: (spec: Record<string, 1 | -1>) => ({
            limit: (n: number) => ({
                lean: async () =>
                    rows
                        .filter((row) => matches(row, filter))
                        .sort((a, b) => {
                            for (const [key, dir] of Object.entries(spec)) {
                                const diff = key === "_id" ? cmpId(a._id, b._id) : a.timestamp.getTime() - b.timestamp.getTime()
                                if (diff) return diff * dir
                            }
                            return 0
                        })
                        .slice(0, n),
            }),
        }),
    })),
}

vi.mock("@/lib/db", () => ({ dbConnect: vi.fn(async () => undefined) }))
vi.mock("@/lib/db/models/AuditLog", () => ({ AuditLog }))
vi.mock("@/lib/db/models/User", () => ({ User: { find: () => ({ select: () => ({ lean: async () => [] }) }) } }))

const { listAudit } = await import("@/features/audit/server/service")

/** `_id` cuja ordem é a INVERSA da dos timestamps (o mais novo tem o menor id). */
const seedInverse = (count: number) => {
    for (let i = 0; i < count; i += 1) {
        const hex = (0xffffff - i).toString(16).padStart(24, "0")
        rows.push({ _id: new Types.ObjectId(hex), timestamp: new Date(Date.UTC(2026, 11, 10, 10, i)), userId: "u", entidade: "ItemDespensa", entidadeId: `e${i}`, acao: "MIGRAR_EMBALAGEM_DESPENSA" })
    }
}

describe("listagem da auditoria", () => {
    beforeEach(() => {
        rows.length = 0
    })

    it("ordena pelo timestamp mesmo com _id em ordem inversa e atravessa as páginas sem pular nem repetir", async () => {
        seedInverse(5)
        const seen: string[] = []
        let cursor: string | undefined
        do {
            const page = await listAudit(auditQuerySchema.parse({ limit: 2, ...(cursor ? { cursor } : {}) }))
            seen.push(...page.items.map((item) => item.entidadeId))
            cursor = page.nextCursor ?? undefined
        } while (cursor)
        expect(seen).toEqual(["e4", "e3", "e2", "e1", "e0"])
    })

    it("mesmo timestamp: o _id desempata e o cursor não perde o evento empatado", async () => {
        const timestamp = new Date("2026-12-10T10:00:00Z")
        for (const hex of ["a", "b", "c"]) rows.push({ _id: new Types.ObjectId(hex.repeat(24)), timestamp, userId: "u", entidade: "X", entidadeId: hex, acao: "CRIAR" })
        const first = await listAudit(auditQuerySchema.parse({ limit: 2 }))
        expect(first.items.map((item) => item.entidadeId)).toEqual(["c", "b"])
        expect(first.nextCursor).toBe(`${timestamp.getTime()}_${"b".repeat(24)}`)
        const second = await listAudit(auditQuerySchema.parse({ limit: 2, cursor: first.nextCursor }))
        expect(second.items.map((item) => item.entidadeId)).toEqual(["a"])
        expect(second.nextCursor).toBeNull()
    })

    it("cursor fora do formato é recusado; o antigo (só o _id) e o composto são aceitos", () => {
        expect(auditQuerySchema.safeParse({ cursor: "x".repeat(24) }).success).toBe(false)
        expect(auditQuerySchema.safeParse({ cursor: "123_abc" }).success).toBe(false)
        expect(auditQuerySchema.safeParse({ cursor: "a".repeat(24) }).success).toBe(true)
        expect(auditQuerySchema.safeParse({ cursor: `1796914750526_${"a".repeat(24)}` }).success).toBe(true)
    })

    it("aba aberta antes da mudança: o cursor antigo continua a partir do timestamp do evento", async () => {
        seedInverse(5)
        // A página antiga terminou em e3 e devolveu só o _id dele.
        const legacyCursor = String(rows.find((row) => row.entidadeId === "e3")!._id)
        const page = await listAudit(auditQuerySchema.parse({ limit: 10, cursor: legacyCursor }))
        expect(page.items.map((item) => item.entidadeId)).toEqual(["e2", "e1", "e0"])
    })

    it("cursor antigo de um evento que não existe mais: 409 com a orientação de recarregar", async () => {
        seedInverse(2)
        await expect(listAudit(auditQuerySchema.parse({ cursor: "f".repeat(24) }))).rejects.toMatchObject({ status: 409, code: "AUDIT_CURSOR_GONE", message: "A lista de auditoria mudou. Recarregue a página para continuar." })
    })

    it("o modelo declara o índice da listagem (timestamp + _id) e a subida o garante com a coleção capped", async () => {
        const { AuditLog: model } = await vi.importActual<typeof import("@/lib/db/models/AuditLog")>("@/lib/db/models/AuditLog")
        expect(model.schema.indexes()).toContainEqual([{ timestamp: -1, _id: -1 }, expect.objectContaining({ name: "audit_logs_timestamp_id" })])
    })
})
