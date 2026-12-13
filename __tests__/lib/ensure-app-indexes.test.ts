import { describe, expect, it, vi } from "vitest"

/**
 * Índices da subida (`ensureAppIndexes`): a coleção capped `audit_logs` é criada (`init()`) antes dos índices dela,
 * inclusive o da listagem (timestamp + _id), e a migração só termina quando eles terminam.
 */

const log: string[] = []
const deferred = () => {
    let resolve!: () => void
    const promise = new Promise<void>((done) => (resolve = done))
    return { promise, resolve }
}
const auditInit = deferred()
const auditIndexes = deferred()

const plain = (name: string) => ({ createIndexes: vi.fn(async () => void log.push(`${name}.createIndexes`)) })
const AuditLog = {
    init: vi.fn(async () => {
        log.push("AuditLog.init:start")
        await auditInit.promise
        log.push("AuditLog.init:end")
    }),
    createIndexes: vi.fn(async () => {
        log.push("AuditLog.createIndexes:start")
        await auditIndexes.promise
        log.push("AuditLog.createIndexes:end")
    }),
}

vi.mock("@/lib/db/models/User", () => ({ User: plain("User") }))
vi.mock("@/lib/db/models/Role", () => ({ Role: plain("Role") }))
vi.mock("@/lib/db/models/LegalVersion", () => ({ LegalVersion: plain("LegalVersion") }))
vi.mock("@/lib/db/models/LandingVersion", () => ({ LandingVersion: plain("LandingVersion") }))
vi.mock("@/lib/db/models/AppMigration", () => ({ AppMigration: plain("AppMigration") }))
vi.mock("@/lib/db/models/PantryItem", () => ({ PantryItem: plain("PantryItem") }))
vi.mock("@/lib/db/models/PantryStorageTrash", () => ({ PantryStorageTrash: plain("PantryStorageTrash") }))
vi.mock("@/lib/db/models/PantrySaveReceipt", () => ({ PantrySaveReceipt: plain("PantrySaveReceipt") }))
vi.mock("@/lib/db/models/PantrySubmission", () => ({ PantrySubmission: plain("PantrySubmission") }))
vi.mock("@/lib/db/models/PendingAudit", () => ({ PendingAudit: plain("PendingAudit") }))
vi.mock("@/lib/db/models/Recipe", () => ({ Recipe: plain("Recipe") }))
vi.mock("@/lib/db/models/RecipeGeneration", () => ({ RecipeGeneration: plain("RecipeGeneration") }))
vi.mock("@/lib/db/models/RecipePreference", () => ({ RecipePreference: plain("RecipePreference") }))
vi.mock("@/lib/db/models/AuditLog", () => ({ AuditLog }))
vi.mock("@/features/engramind/server/models", () => ({ EngramindWebhookEvent: plain("EngramindWebhookEvent"), PendingWrite: plain("PendingWrite") }))

const { ensureAppIndexes } = await import("@/lib/db/migrations/ensure-app-indexes")

describe("índices da subida", () => {
    it("audit_logs: os índices só começam depois do init() e a subida espera os dois e cria os índices das receitas", async () => {
        let done = false
        const running = ensureAppIndexes().then(() => {
            done = true
        })
        await vi.waitFor(() => expect(log).toContain("AuditLog.init:start"))
        expect(AuditLog.createIndexes).not.toHaveBeenCalled()

        auditInit.resolve()
        await vi.waitFor(() => expect(log).toContain("AuditLog.createIndexes:start"))
        expect(log.indexOf("AuditLog.init:end")).toBeLessThan(log.indexOf("AuditLog.createIndexes:start"))
        await new Promise((resolve) => setTimeout(resolve, 10))
        expect(done).toBe(false)

        auditIndexes.resolve()
        await running
        expect(done).toBe(true)
        expect(log).toContain("PendingAudit.createIndexes")
        expect(log).toEqual(expect.arrayContaining(["Recipe.createIndexes", "RecipeGeneration.createIndexes", "RecipePreference.createIndexes"]))
    })
})
