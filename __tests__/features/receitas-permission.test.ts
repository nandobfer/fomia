import { beforeEach, describe, expect, it, vi } from "vitest"
import { memoryModel } from "../helpers/memory-model"

/**
 * Permissão das receitas: entra uma única vez nos perfis que usam a despensa (migração + Membro de fábrica) e, depois
 * de retirada pelo administrador, não volta na próxima subida.
 */

const roles = memoryModel()
const migrations = memoryModel()

vi.mock("@/lib/db/models/Role", () => ({ Role: roles }))
vi.mock("@/lib/db/models/AppMigration", () => ({ AppMigration: migrations }))

const { grantRecipesPermission } = await import("@/lib/db/migrations/grant-recipes-permission")
const { seedRoles } = await import("@/lib/db/migrations/seed-roles")

const permissionsOf = (slug: string) => roles.docs.find((role) => role.slug === slug)!.permissoes

describe("permissão das receitas nos perfis", () => {
    beforeEach(() => {
        roles.reset()
        migrations.reset()
    })

    it("concede só aos perfis com a despensa, uma única vez (o coringa não muda)", async () => {
        roles.seed({ slug: "administrador", permissoes: ["*"] })
        const cozinha = roles.seed({ slug: "cozinha", permissoes: ["pantry.use"] })
        roles.seed({ slug: "auditor", permissoes: ["audit.view"] })
        await grantRecipesPermission()
        expect(permissionsOf("cozinha")).toEqual(["pantry.use", "recipes.use"])
        expect(permissionsOf("auditor")).toEqual(["audit.view"])
        expect(permissionsOf("administrador")).toEqual(["*"])

        await roles.updateOne({ _id: cozinha._id }, { $set: { permissoes: ["pantry.use"] } })
        await grantRecipesPermission()
        expect(permissionsOf("cozinha")).toEqual(["pantry.use"])
        expect(migrations.docs).toHaveLength(1)
    })

    it("o perfil Membro de fábrica já nasce com a despensa e as receitas", async () => {
        await seedRoles()
        expect(permissionsOf("membro")).toEqual(["pantry.use", "recipes.use"])
    })
})
