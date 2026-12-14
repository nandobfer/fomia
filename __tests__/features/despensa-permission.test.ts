import { beforeEach, describe, expect, it, vi } from "vitest"
import { memoryModel } from "../helpers/memory-model"

/**
 * Permissão da despensa: vem em todos os perfis (migração única + perfil Membro de fábrica) e, depois de retirada
 * pelo administrador, não volta na próxima subida.
 */

const roles = memoryModel()
const migrations = memoryModel()

vi.mock("@/lib/db/models/Role", () => ({ Role: roles }))
vi.mock("@/lib/db/models/AppMigration", () => ({ AppMigration: migrations }))

const { grantPantryPermission } = await import("@/lib/db/migrations/grant-pantry-permission")
const { seedRoles } = await import("@/lib/db/migrations/seed-roles")

describe("permissão da despensa nos perfis", () => {
    beforeEach(() => {
        roles.reset()
        migrations.reset()
    })

    it("concede uma única vez a todos os perfis (o coringa não muda)", async () => {
        roles.seed({ slug: "administrador", permissoes: ["*"] })
        const editor = roles.seed({ slug: "editor", permissoes: ["users.view"] })
        await grantPantryPermission()
        expect(roles.docs.find((role) => role.slug === "editor")!.permissoes).toEqual(["users.view", "pantry.use"])
        expect(roles.docs.find((role) => role.slug === "administrador")!.permissoes).toEqual(["*"])

        // O administrador retira; a próxima subida não devolve.
        await roles.updateOne({ _id: editor._id }, { $set: { permissoes: ["users.view"] } })
        await grantPantryPermission()
        expect(roles.docs.find((role) => role.slug === "editor")!.permissoes).toEqual(["users.view"])
        expect(migrations.docs).toHaveLength(1)
    })

    it("o perfil Membro de fábrica já nasce com a despensa", async () => {
        await seedRoles()
        expect(roles.docs.find((role) => role.slug === "membro")!.permissoes).toEqual(["pantry.use", "recipes.use"])
    })
})
