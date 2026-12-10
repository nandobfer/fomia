import { beforeEach, describe, expect, it, vi } from "vitest"
import { Types } from "mongoose"
import { memoryModel } from "../helpers/memory-model"
import { memoryTransaction } from "../helpers/memory-transaction"
import { EMPTY_NUTRITION } from "@/features/despensa/schemas"

/**
 * Migração da FOM-3 (`migrate-pantry-packaging`): itens e propostas do formato antigo (`quantidade` + `unidade`) viram
 * embalagens × conteúdo, repetidos com o mesmo código de barras são somados no mais antigo e o índice único parcial é
 * criado antes de o antigo sair. Idempotente e com a falha propagada até o boot.
 */

const items = memoryModel()
const submissions = memoryModel()
const migrations = memoryModel()
const recordAudit = vi.fn(async () => undefined)

interface FakeIndex {
    name: string
    key: Record<string, number>
    unique?: boolean
    partialFilterExpression?: unknown
}
const OLD_INDEX: FakeIndex = { name: "userId_1_codigoBarras_1", key: { userId: 1, codigoBarras: 1 } }
const indexState = { list: [] as FakeIndex[], log: [] as string[], failCreate: false, dropNotFound: false }
const collection = {
    indexes: vi.fn(async () => indexState.list.map((index) => ({ ...index }))),
    createIndex: vi.fn(async (key: Record<string, number>, options: { name: string; unique: boolean; partialFilterExpression: unknown }) => {
        indexState.log.push(`create:${options.name}`)
        if (indexState.failCreate) throw Object.assign(new Error("E11000 duplicate key error collection: fomia.pantry_items"), { code: 11000 })
        indexState.list.push({ key, ...options })
        return options.name
    }),
    dropIndex: vi.fn(async (name: string) => {
        indexState.log.push(`drop:${name}`)
        if (indexState.dropNotFound) throw Object.assign(new Error("index not found"), { code: 27, codeName: "IndexNotFound" })
        indexState.list = indexState.list.filter((index) => index.name !== name)
    }),
}
Object.assign(items, { collection })

vi.mock("@/lib/db/models/PantryItem", async (importOriginal) => ({ ...(await importOriginal<object>()), PantryItem: items }))
vi.mock("@/lib/db/models/PantrySubmission", () => ({ PantrySubmission: submissions }))
vi.mock("@/lib/db/models/AppMigration", () => ({ AppMigration: migrations }))
vi.mock("@/lib/db/transaction", () => ({ withMigrationTransaction: memoryTransaction(items), withTransaction: memoryTransaction(items) }))
vi.mock("@/lib/audit/record", () => ({ recordAudit }))

const { migratePantryPackaging, PANTRY_PACKAGING_MIGRATION } = await import("@/lib/db/migrations/migrate-pantry-packaging")
const { PANTRY_BARCODE_UNIQUE_INDEX } = await import("@/lib/db/models/PantryItem")

const ana = new Types.ObjectId()
const bia = new Types.ObjectId()
/** Item gravado no formato antigo (antes da FOM-3). */
const legacyItem = (overrides: Record<string, unknown> = {}) =>
    items.seed({ userId: ana, nome: "Arroz", nomeNormalizado: "arroz", quantidade: 96, unidade: "g", categorias: [], categoriasNormalizadas: [], marca: null, codigoBarras: null, nutricional: { ...EMPTY_NUTRITION }, nutricionalExtra: [], fotos: [], versao: 0, ...overrides })
/** Item já no formato novo. */
const newItem = (overrides: Record<string, unknown> = {}) =>
    items.seed({ userId: ana, nome: "Arroz", nomeNormalizado: "arroz", quantidade: 1, embalagem: "pacote", conteudoValor: 5, conteudoUnidade: "kg", categorias: [], categoriasNormalizadas: [], marca: null, codigoBarras: null, nutricional: { ...EMPTY_NUTRITION }, nutricionalExtra: [], fotos: [], versao: 0, ...overrides })
const actions = () => recordAudit.mock.calls.map((call) => (call as unknown as [{ acao: string }])[0].acao)

describe("migração de embalagens da despensa", () => {
    beforeEach(() => {
        items.reset()
        submissions.reset()
        migrations.reset()
        vi.clearAllMocks()
        Object.assign(indexState, { list: [{ ...OLD_INDEX }], log: [], failCreate: false, dropNotFound: false })
    })

    it("converte o formato antigo: peso/volume vira 1 unidade com esse conteúdo; unidade mantém a contagem; zero fica em falta", async () => {
        const macarrao = legacyItem({ nome: "Macarrão instantâneo", quantidade: 96, unidade: "g", codigoBarras: "7891079014110" })
        const ovos = legacyItem({ nome: "Ovos", quantidade: 12, unidade: "unidade" })
        const leite = legacyItem({ nome: "Leite", quantidade: 0, unidade: "l" })
        newItem({ nome: "Feijão" })

        const result = await migratePantryPackaging()

        expect(result).toEqual({ migrados: 3, mantidos: 1, mesclados: 0, propostasConvertidas: 0, codigosVazios: 0 })
        const byId = (id: Types.ObjectId) => items.docs.find((doc) => String(doc._id) === String(id))!
        expect(byId(macarrao._id)).toMatchObject({ quantidade: 1, embalagem: "unidade", conteudoValor: 96, conteudoUnidade: "g" })
        expect(byId(ovos._id)).toMatchObject({ quantidade: 12, embalagem: "unidade", conteudoValor: null, conteudoUnidade: null })
        expect(byId(leite._id)).toMatchObject({ quantidade: 0, embalagem: "unidade", conteudoValor: null, conteudoUnidade: null })
        // Nenhum item fica sem o campo novo nem com o antigo.
        expect(items.docs.every((doc) => typeof doc.embalagem === "string" && !("unidade" in doc))).toBe(true)
        expect(recordAudit).toHaveBeenCalledWith(expect.objectContaining({ acao: "MIGRAR_EMBALAGEM_DESPENSA", userId: String(ana), entidadeId: String(macarrao._id), antes: { quantidade: 96, unidade: "g" }, depois: { quantidade: 1, embalagem: "unidade", conteudoValor: 96, conteudoUnidade: "g" } }))
        expect(migrations.docs).toEqual([expect.objectContaining({ nome: PANTRY_PACKAGING_MIGRATION, resultado: result })])
    })

    it("rodar de novo não altera nada e mantém o resultado da execução que migrou", async () => {
        legacyItem()
        legacyItem({ nome: "Ovos", quantidade: 6, unidade: "unidade" })
        const first = await migratePantryPackaging()
        const snapshot = items.snapshot()
        vi.clearAllMocks()

        const second = await migratePantryPackaging()

        expect(second).toEqual({ migrados: 0, mantidos: 2, mesclados: 0, propostasConvertidas: 0, codigosVazios: 0 })
        const withoutTime = (rows: typeof snapshot) => rows.map((doc) => ({ ...doc, updatedAt: null }))
        expect(withoutTime(items.snapshot())).toEqual(withoutTime(snapshot))
        expect(recordAudit).not.toHaveBeenCalled()
        expect(collection.createIndex).not.toHaveBeenCalled()
        expect(collection.dropIndex).not.toHaveBeenCalled()
        expect(migrations.docs).toHaveLength(1)
        expect(migrations.docs[0]!.resultado).toEqual(first)
    })

    it("base vazia e sem coleção: cria só o índice, sem erro", async () => {
        indexState.list = []
        collection.indexes.mockRejectedValueOnce(Object.assign(new Error("ns does not exist"), { code: 26, codeName: "NamespaceNotFound" }))
        const result = await migratePantryPackaging()
        expect(result).toEqual({ migrados: 0, mantidos: 0, mesclados: 0, propostasConvertidas: 0, codigosVazios: 0 })
        expect(indexState.log).toEqual([`create:${PANTRY_BARCODE_UNIQUE_INDEX}`])
    })

    it("código de barras vazio vira null (fica fora do índice único)", async () => {
        newItem({ codigoBarras: "" })
        newItem({ nome: "Feijão", codigoBarras: "" })
        const result = await migratePantryPackaging()
        expect(result.codigosVazios).toBe(2)
        expect(items.docs.map((doc) => doc.codigoBarras)).toEqual([null, null])
    })

    it("repetidos com o mesmo código da mesma pessoa somam no mais antigo; outra pessoa com o mesmo código fica", async () => {
        const antigo = legacyItem({ nome: "Arroz", quantidade: 1, unidade: "kg", codigoBarras: "789", createdAt: new Date("2026-01-01"), categorias: ["Grãos"], fotos: [{ id: "f1", key: "k1", mediaType: "image/jpeg" }] })
        const novo = legacyItem({ nome: "Arroz Tio", quantidade: 2, unidade: "kg", codigoBarras: "789", createdAt: new Date("2026-06-01"), marca: "Tio", categorias: ["Básicos"], fotos: [{ id: "f2", key: "k2", mediaType: "image/jpeg" }] })
        const outraPessoa = legacyItem({ userId: bia, quantidade: 1, unidade: "kg", codigoBarras: "789" })

        const result = await migratePantryPackaging()

        expect(result).toMatchObject({ migrados: 3, mesclados: 1, mantidos: 0 })
        expect(items.docs.map((doc) => String(doc._id)).sort()).toEqual([String(antigo._id), String(outraPessoa._id)].sort())
        const kept = items.docs.find((doc) => String(doc._id) === String(antigo._id))!
        // 1 unidade de 1 kg + 1 unidade de 2 kg (mesmo código): embalagens somadas, vale a embalagem do mais antigo.
        expect(kept).toMatchObject({ nome: "Arroz", quantidade: 2, embalagem: "unidade", conteudoValor: 1, conteudoUnidade: "kg", marca: "Tio", categorias: ["Grãos", "Básicos"], categoriasNormalizadas: ["graos", "basicos"], versao: 1 })
        expect((kept.fotos as { key: string }[]).map((foto) => foto.key)).toEqual(["k1", "k2"])
        expect(items.docs.some((doc) => String(doc._id) === String(novo._id))).toBe(false)
        expect(actions()).toContain("MESCLAR_CODIGO_DESPENSA")
        // A soma vem antes do índice único.
        expect(indexState.log[0]).toBe(`create:${PANTRY_BARCODE_UNIQUE_INDEX}`)
    })

    it("cria o índice único parcial e confere antes de remover o antigo (localizado pelas chaves)", async () => {
        indexState.list = [{ name: "_id_", key: { _id: 1 } }, { name: "nome-diferente", key: { userId: 1, codigoBarras: 1 } }, { name: "userId_1_nomeNormalizado_1", key: { userId: 1, nomeNormalizado: 1 } }]
        await migratePantryPackaging()
        expect(indexState.log).toEqual([`create:${PANTRY_BARCODE_UNIQUE_INDEX}`, "drop:nome-diferente"])
        expect(indexState.list).toEqual([
            { name: "_id_", key: { _id: 1 } },
            { name: "userId_1_nomeNormalizado_1", key: { userId: 1, nomeNormalizado: 1 } },
            { name: PANTRY_BARCODE_UNIQUE_INDEX, key: { userId: 1, codigoBarras: 1 }, unique: true, partialFilterExpression: { codigoBarras: { $type: "string" } } },
        ])
    })

    it("índice antigo já removido por outra instância (IndexNotFound): sucesso", async () => {
        indexState.dropNotFound = true
        await expect(migratePantryPackaging()).resolves.toMatchObject({ mesclados: 0 })
        expect(indexState.log).toEqual([`create:${PANTRY_BARCODE_UNIQUE_INDEX}`, `drop:${OLD_INDEX.name}`])
    })

    it("falha ao criar o índice novo: o antigo fica e a subida falha", async () => {
        indexState.failCreate = true
        const { registerMigrations, runMigrations } = await import("@/lib/db/migrations")
        registerMigrations({ name: "migrate-pantry-packaging", run: async () => void (await migratePantryPackaging()) })
        await expect(runMigrations()).rejects.toMatchObject({ code: 11000 })
        expect(indexState.log).toEqual([`create:${PANTRY_BARCODE_UNIQUE_INDEX}`])
        expect(indexState.list).toEqual([OLD_INDEX])
    })

    it("falha ao listar os índices não vira lista vazia", async () => {
        collection.indexes.mockRejectedValueOnce(Object.assign(new Error("not authorized"), { code: 13 }))
        await expect(migratePantryPackaging()).rejects.toMatchObject({ code: 13 })
        expect(collection.createIndex).not.toHaveBeenCalled()
    })

    it("índice com o nome novo e outra definição: para com erro em vez de criar outro", async () => {
        indexState.list = [{ name: PANTRY_BARCODE_UNIQUE_INDEX, key: { userId: 1, codigoBarras: 1 } }]
        await expect(migratePantryPackaging()).rejects.toThrow("outra definição")
        expect(collection.createIndex).not.toHaveBeenCalled()
    })

    it("propostas de conferência aberta no formato antigo são convertidas e a revisão sobe", async () => {
        const comum = { nome: "Arroz", categorias: [], marca: null, codigoBarras: null, nutricional: { ...EMPTY_NUTRITION }, nutricionalExtra: [], fotos: [], foraDaNota: false }
        const aberta = submissions.seed({ userId: ana, status: "conferencia", propostas: [{ ...comum, chave: "k1", quantidade: 5, unidade: "kg" }, { ...comum, chave: "k2", quantidade: 3, unidade: "unidade" }], revisao: 4 })
        const nova = submissions.seed({ userId: bia, status: "conferencia", propostas: [{ ...comum, chave: "k1", embalagem: "pacote", quantidade: 1, conteudoValor: 5, conteudoUnidade: "kg" }], revisao: 2 })

        const result = await migratePantryPackaging()

        expect(result.propostasConvertidas).toBe(1)
        const converted = submissions.docs.find((doc) => String(doc._id) === String(aberta._id))!
        expect(converted.revisao).toBe(5)
        expect(converted.propostas).toEqual([
            { ...comum, chave: "k1", quantidade: 1, embalagem: "unidade", conteudoValor: 5, conteudoUnidade: "kg" },
            { ...comum, chave: "k2", quantidade: 3, embalagem: "unidade", conteudoValor: null, conteudoUnidade: null },
        ])
        expect(submissions.docs.find((doc) => String(doc._id) === String(nova._id))!.revisao).toBe(2)
        // E a conferência abre com elas (o schema novo aceita).
        const { reviewItemSchema } = await import("@/features/despensa/schemas")
        expect((converted.propostas as unknown[]).every((row) => reviewItemSchema.safeParse(row).success)).toBe(true)
    })
})
