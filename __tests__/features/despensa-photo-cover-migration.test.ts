import { beforeEach, describe, expect, it, vi } from "vitest"
import { Types } from "mongoose"
import { memoryModel } from "../helpers/memory-model"

/**
 * Migração da FOM-10 (`migrate-pantry-photo-cover`): a capa marcada na primeira foto dos itens antigos (uma só), a
 * lista de nomes da nota e os campos do escaneador tirados dos envios abertos. Idempotente e com a falha propagada até
 * o boot.
 */

const items = memoryModel()
const submissions = memoryModel()

vi.mock("@/lib/db/models/PantryItem", () => ({ PantryItem: items }))
vi.mock("@/lib/db/models/PantrySubmission", () => ({ PantrySubmission: submissions }))

const { migratePantryPhotoCover, MIGRATE_PANTRY_PHOTO_COVER } = await import("@/lib/db/migrations/migrate-pantry-photo-cover")

const foto = (id: string, capa?: boolean) => ({ id, key: `k/${id}.jpg`, mediaType: "image/jpeg", ...(capa === undefined ? {} : { capa }) })

describe("migração da capa das fotos", () => {
    beforeEach(() => {
        items.reset()
        submissions.reset()
    })

    it("marca a primeira foto como capa, inicia os nomes da nota e tira os campos do escaneador; de novo, não muda nada", async () => {
        const antigo = items.seed({ userId: new Types.ObjectId(), nome: "Arroz", fotos: [foto("a"), foto("b")] })
        const duasCapas = items.seed({ userId: new Types.ObjectId(), nome: "Feijão", fotos: [foto("c"), foto("d", true), foto("e", true)], nomesNota: [] })
        const semFoto = items.seed({ userId: new Types.ObjectId(), nome: "Sal", fotos: [], nomesNota: ["SAL"] })
        const envio = submissions.seed({ userId: new Types.ObjectId(), status: "rascunho", codigoEscaneado: "7891000100103", fotos: [{ id: "p", key: "k", tipo: "embalagem", mediaType: "image/jpeg", nome: "", papel: "rotulo" }] })

        expect(await migratePantryPhotoCover()).toEqual({ capas: 2, nomesNota: 1, envios: 1 })

        const byId = (id: unknown) => items.docs.find((doc) => String(doc._id) === String(id))!
        expect((byId(antigo._id).fotos as { id: string; capa: boolean }[]).map((row) => [row.id, row.capa])).toEqual([
            ["a", true],
            ["b", false],
        ])
        expect(byId(antigo._id)).toMatchObject({ nomesNota: [], nomesNotaNormalizados: [] })
        expect((byId(duasCapas._id).fotos as { capa: boolean }[]).map((row) => row.capa)).toEqual([false, true, false])
        expect(byId(semFoto._id)).toMatchObject({ fotos: [], nomesNota: ["SAL"] })
        const migrado = submissions.docs.find((doc) => String(doc._id) === String(envio._id))!
        expect("codigoEscaneado" in migrado).toBe(false)
        expect(migrado.fotos).toEqual([{ id: "p", key: "k", tipo: "embalagem", mediaType: "image/jpeg", nome: "" }])

        const writes = vi.spyOn(items, "updateOne")
        const submissionWrites = vi.spyOn(submissions, "updateOne")
        expect(await migratePantryPhotoCover()).toEqual({ capas: 0, nomesNota: 0, envios: 0 })
        expect(writes).not.toHaveBeenCalled()
        expect(submissionWrites).not.toHaveBeenCalled()
    })

    it("mudança gravada por outra instância entre a leitura e a escrita não é desfeita: relê e recalcula", async () => {
        const item = items.seed({ userId: new Types.ObjectId(), nome: "Arroz", fotos: [foto("a"), foto("b")], versao: 2 })
        const envio = submissions.seed({ userId: new Types.ObjectId(), status: "rascunho", revisao: 4, codigoEscaneado: "7891000100103", fotos: [{ id: "p", key: "k", tipo: "embalagem", mediaType: "image/jpeg", nome: "", papel: "rotulo" }] })
        const findItems = items.find
        const findSubmissions = submissions.find
        // A outra instância já atende: logo depois da leitura da migração, a pessoa escolhe a capa "b" e acrescenta "c";
        // no envio, uma foto nova entra.
        items.find = (...args: Parameters<typeof findItems>) => {
            const query = findItems(...args)
            return { ...query, lean: async () => {
                const rows = await query.lean()
                const doc = items.docs.find((row) => String(row._id) === String(item._id))!
                doc.fotos = [foto("a", false), foto("b", true), foto("c", false)]
                doc.versao = 3
                return rows
            } }
        }
        submissions.find = (...args: Parameters<typeof findSubmissions>) => {
            const query = findSubmissions(...args)
            return { ...query, lean: async () => {
                const rows = await query.lean()
                const doc = submissions.docs.find((row) => String(row._id) === String(envio._id))!
                doc.fotos = [...(doc.fotos as unknown[]), { id: "nova", key: "k2", tipo: "embalagem", mediaType: "image/jpeg", nome: "" }]
                doc.revisao = 5
                return rows
            } }
        }
        try {
            await migratePantryPhotoCover()
        } finally {
            items.find = findItems
            submissions.find = findSubmissions
        }
        const saved = items.docs[0]!
        expect((saved.fotos as { id: string; capa: boolean }[]).map((row) => `${row.id}${row.capa ? "*" : ""}`)).toEqual(["a", "b*", "c"])
        const migrado = submissions.docs[0]!
        expect((migrado.fotos as { id: string }[]).map((row) => row.id)).toEqual(["p", "nova"])
        expect("codigoEscaneado" in migrado).toBe(false)
        expect((migrado.fotos as Record<string, unknown>[]).some((row) => "papel" in row)).toBe(false)
    })

    it("falha na migração sobe até o boot (o inicializador rejeita)", async () => {
        const find = items.find
        items.find = () => {
            throw new Error("Mongo fora")
        }
        try {
            const { registerMigrations, runMigrations } = await import("@/lib/db/migrations")
            registerMigrations({ name: MIGRATE_PANTRY_PHOTO_COVER, run: async () => void (await migratePantryPhotoCover()) })
            await expect(runMigrations()).rejects.toThrow("Mongo fora")
        } finally {
            items.find = find
        }
    })
})
