import { beforeEach, describe, expect, it, vi } from "vitest"
import { Types } from "mongoose"
import { memoryModel } from "../helpers/memory-model"
import { EMPTY_NUTRITION } from "@/features/despensa/schemas"

/**
 * Somar embalagens a um item salvo (escaneador): soma sobre a versão lida, refeita quando um ajuste entra no meio,
 * 409 depois de 3 conflitos, soma não finita recusada, código diferente do item e item de outra pessoa: 404.
 */

const items = memoryModel()
const recordAudit = vi.fn(async () => undefined)

vi.mock("@/lib/db", () => ({ dbConnect: vi.fn(async () => undefined) }))
vi.mock("@/lib/db/models/PantryItem", () => ({ PantryItem: items }))
vi.mock("@/lib/db/transaction", () => ({ withTransaction: async (fn: (session: null) => Promise<unknown>) => fn(null) }))
vi.mock("@/lib/audit/record", () => ({ recordAudit }))
vi.mock("@/features/despensa/server/storage-trash", () => ({ queuePhotoDeletion: vi.fn(), flushPhotoDeletionQuietly: vi.fn() }))

const { addPantryPackages, listPantryItems } = await import("@/features/despensa/server/items")

const userId = new Types.ObjectId().toHexString()
const CODIGO = "7891000100103"
const seed = (overrides: Record<string, unknown> = {}) =>
    items.seed({ userId: new Types.ObjectId(userId), nome: "Arroz", nomeNormalizado: "arroz", quantidade: 2, embalagem: "pacote", conteudoValor: 5, conteudoUnidade: "kg", categorias: [], categoriasNormalizadas: [], marca: null, codigoBarras: CODIGO, nutricional: { ...EMPTY_NUTRITION }, nutricionalExtra: [], fotos: [], versao: 0, ...overrides })

describe("somar embalagens (escaneador)", () => {
    beforeEach(() => {
        items.reset()
        vi.clearAllMocks()
    })

    it("soma à quantidade atual (2 + 1 = 3), sobe a versão e audita com o código", async () => {
        const item = seed()
        const dto = await addPantryPackages(userId, String(item._id), { embalagens: 1, codigo: CODIGO })
        expect(dto.quantidade).toBe(3)
        expect(items.docs[0]).toMatchObject({ quantidade: 3, versao: 1 })
        expect(recordAudit).toHaveBeenCalledWith(
            expect.objectContaining({
                acao: "ADICIONAR_EMBALAGENS_DESPENSA",
                antes: { quantidade: 2, embalagem: "pacote", conteudoValor: 5, conteudoUnidade: "kg" },
                depois: { quantidade: 3, embalagem: "pacote", conteudoValor: 5, conteudoUnidade: "kg", embalagensAdicionadas: 1, codigoEscaneado: CODIGO },
            }),
        )
    })

    it("ajuste concorrente: a soma é refeita sobre o valor novo, sem perder o ajuste", async () => {
        const item = seed()
        const update = items.findOneAndUpdate
        let first = true
        items.findOneAndUpdate = ((filter, change, options) => {
            if (first) {
                first = false
                // Outra aba ajusta para 10 entre a leitura e a gravação.
                Object.assign(items.docs[0]!, { quantidade: 10, versao: 1 })
            }
            return update(filter, change, options)
        }) as typeof update
        try {
            const dto = await addPantryPackages(userId, String(item._id), { embalagens: 2, codigo: CODIGO })
            expect(dto.quantidade).toBe(12)
        } finally {
            items.findOneAndUpdate = update
        }
        expect(items.docs[0]).toMatchObject({ quantidade: 12, versao: 2 })
        expect(recordAudit).toHaveBeenCalledTimes(1)
    })

    it("depois de 3 conflitos seguidos responde 409 PANTRY_CHANGED sem gravar", async () => {
        const item = seed()
        const update = items.findOneAndUpdate
        items.findOneAndUpdate = ((filter, change, options) => {
            const row = items.docs[0]!
            row.versao = (row.versao as number) + 1
            return update(filter, change, options)
        }) as typeof update
        try {
            await expect(addPantryPackages(userId, String(item._id), { embalagens: 1, codigo: CODIGO })).rejects.toMatchObject({ status: 409, code: "PANTRY_CHANGED" })
        } finally {
            items.findOneAndUpdate = update
        }
        expect(items.docs[0]!.quantidade).toBe(2)
        expect(recordAudit).not.toHaveBeenCalled()
    })

    it("soma que passa do maior número finito responde 400 QUANTITY_OVERFLOW", async () => {
        const item = seed({ quantidade: Number.MAX_VALUE })
        await expect(addPantryPackages(userId, String(item._id), { embalagens: Number.MAX_VALUE, codigo: CODIGO })).rejects.toMatchObject({ status: 400, code: "QUANTITY_OVERFLOW" })
        expect(items.docs[0]!.quantidade).toBe(Number.MAX_VALUE)
    })

    it("código diferente do item, id inválido ou item de outra pessoa: 404", async () => {
        const item = seed()
        const other = seed({ userId: new Types.ObjectId() })
        await expect(addPantryPackages(userId, String(item._id), { embalagens: 1, codigo: "7890000000001" })).rejects.toMatchObject({ status: 404 })
        await expect(addPantryPackages(userId, "x", { embalagens: 1, codigo: CODIGO })).rejects.toMatchObject({ status: 404 })
        await expect(addPantryPackages(userId, String(other._id), { embalagens: 1, codigo: CODIGO })).rejects.toMatchObject({ status: 404 })
        expect(items.docs.map((row) => row.quantidade)).toEqual([2, 2])
    })

    it("a busca por código só acha o item da própria pessoa", async () => {
        seed({ userId: new Types.ObjectId() })
        expect(await listPantryItems(userId, { busca: "", categorias: [], codigo: CODIGO })).toEqual([])
        seed({ nome: "Meu arroz" })
        seed({ nome: "Feijão", codigoBarras: "123" })
        expect((await listPantryItems(userId, { busca: "", categorias: [], codigo: ` ${CODIGO} ` })).map((item) => item.nome)).toEqual(["Meu arroz"])
    })
})
