import { describe, expect, it, vi } from "vitest"
import { Types } from "mongoose"
import { memoryModel } from "../helpers/memory-model"

/**
 * Subida do banco: `dbConnect()` roda as migrações registradas e termina — a reconciliação das gerações de receita roda
 * DENTRO dele e não pode chamar `dbConnect()` de novo (esperaria a si mesma para sempre).
 */

const generations = memoryModel()
const noop = async () => undefined

vi.mock("@/lib/db/connection", () => ({ connectMongo: async () => ({}) }))
vi.mock("@/lib/db/models/RecipeGeneration", () => ({ RecipeGeneration: generations }))
vi.mock("@/lib/db/migrations/ensure-app-indexes", () => ({ ensureAppIndexes: noop }))
vi.mock("@/lib/db/migrations/seed-roles", () => ({ seedRoles: noop }))
vi.mock("@/lib/db/migrations/grant-pantry-permission", () => ({ grantPantryPermission: noop }))
vi.mock("@/lib/db/migrations/grant-recipes-permission", () => ({ grantRecipesPermission: noop }))
vi.mock("@/lib/db/migrations/migrate-pantry-packaging", () => ({ migratePantryPackaging: noop }))
vi.mock("@/lib/db/migrations/migrate-pantry-photo-cover", () => ({ migratePantryPhotoCover: noop }))
vi.mock("@/features/despensa/server/reconcile", () => ({ reconcileStalePantrySubmissions: noop, reconcileStaleDeparaReadings: noop }))

const { dbConnect } = await import("@/lib/db")

describe("subida do banco", () => {
    it("dbConnect termina com a reconciliação das gerações e marca as paradas como erro", async () => {
        const stale = generations.seed({ userId: new Types.ObjectId(), status: "processando", processandoDesde: new Date(Date.now() - 60 * 60 * 1000), tentativa: "t" })
        const timeout = new Promise((_, reject) => setTimeout(() => reject(new Error("dbConnect não terminou")), 2000))
        await expect(Promise.race([dbConnect(), timeout])).resolves.toBeDefined()
        expect(generations.docs.find((row) => String(row._id) === String(stale._id))).toMatchObject({ status: "erro", tentativa: null })
    })
})
