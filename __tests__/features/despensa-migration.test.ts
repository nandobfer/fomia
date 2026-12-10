import { beforeEach, describe, expect, it, vi } from "vitest"
import { Types } from "mongoose"
import { memoryModel } from "../helpers/memory-model"
import { memoryTransaction } from "../helpers/memory-transaction"
import { EMPTY_NUTRITION } from "@/features/despensa/schemas"

/**
 * Migração da FOM-3 (`migrate-pantry-packaging`): itens e propostas do formato antigo (`quantidade` + `unidade`) viram
 * embalagens × conteúdo, repetidos com o mesmo código de barras são somados no mais antigo e o índice único parcial é
 * criado antes de o antigo sair. Idempotente, com auditoria e contagem gravadas junto de cada mudança (retomada sem
 * perder nada) e com a falha propagada até o boot.
 */

const items = memoryModel()
const submissions = memoryModel()
// `app_migrations` só recusa o nome repetido depois que o índice único existe (`createIndexes`), como no banco.
const migrationIndex = { created: false }
const migrations = Object.assign(memoryModel({ unique: [(doc) => (migrationIndex.created ? String(doc.nome) : null)] }), {
    createIndexes: vi.fn(async () => {
        migrationIndex.created = true
    }),
})
const pending = memoryModel()
const auditLogs = memoryModel()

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
vi.mock("@/lib/db/models/PendingAudit", () => ({ PendingAudit: pending }))
vi.mock("@/lib/db/models/AuditLog", () => ({ AuditLog: auditLogs }))
vi.mock("@/lib/db/transaction", () => ({ withMigrationTransaction: memoryTransaction(items, submissions, migrations, pending), withTransaction: memoryTransaction(items) }))

const { migratePantryPackaging, MergeOverflowError, PANTRY_PACKAGING_MIGRATION } = await import("@/lib/db/migrations/migrate-pantry-packaging")
const { PANTRY_BARCODE_UNIQUE_INDEX } = await import("@/lib/db/models/PantryItem")
const { auditIdOf, flushPendingAudits } = await import("@/lib/audit/pending")

const ana = new Types.ObjectId()
const bia = new Types.ObjectId()
/** Item gravado no formato antigo (antes da FOM-3). */
const legacyItem = (overrides: Record<string, unknown> = {}) =>
    items.seed({ userId: ana, nome: "Arroz", nomeNormalizado: "arroz", quantidade: 96, unidade: "g", categorias: [], categoriasNormalizadas: [], marca: null, codigoBarras: null, nutricional: { ...EMPTY_NUTRITION }, nutricionalExtra: [], fotos: [], versao: 0, ...overrides })
/** Item já no formato novo. */
const newItem = (overrides: Record<string, unknown> = {}) =>
    items.seed({ userId: ana, nome: "Arroz", nomeNormalizado: "arroz", quantidade: 1, embalagem: "pacote", conteudoValor: 5, conteudoUnidade: "kg", categorias: [], categoriasNormalizadas: [], marca: null, codigoBarras: null, nutricional: { ...EMPTY_NUTRITION }, nutricionalExtra: [], fotos: [], versao: 0, ...overrides })
const actions = () => auditLogs.docs.map((doc) => doc.acao)
const byId = (id: Types.ObjectId) => items.docs.find((doc) => String(doc._id) === String(id))
type Find = typeof items.find

describe("migração de embalagens da despensa", () => {
    beforeEach(() => {
        for (const model of [items, submissions, migrations, pending, auditLogs]) model.reset()
        migrationIndex.created = false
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
        expect(byId(macarrao._id)).toMatchObject({ quantidade: 1, embalagem: "unidade", conteudoValor: 96, conteudoUnidade: "g" })
        expect(byId(ovos._id)).toMatchObject({ quantidade: 12, embalagem: "unidade", conteudoValor: null, conteudoUnidade: null })
        expect(byId(leite._id)).toMatchObject({ quantidade: 0, embalagem: "unidade", conteudoValor: null, conteudoUnidade: null })
        // Nenhum item fica sem o campo novo nem com o antigo.
        expect(items.docs.every((doc) => typeof doc.embalagem === "string" && !("unidade" in doc))).toBe(true)
        expect(auditLogs.docs.find((doc) => doc.entidadeId === String(macarrao._id))).toMatchObject({
            acao: "MIGRAR_EMBALAGEM_DESPENSA",
            userId: String(ana),
            dadosAnteriores: { quantidade: 96, unidade: "g" },
            dadosNovos: { quantidade: 1, embalagem: "unidade", conteudoValor: 96, conteudoUnidade: "g", chaveAuditoria: `MIGRAR_EMBALAGEM_DESPENSA:${String(macarrao._id)}` },
        })
        expect(actions()).toEqual(["MIGRAR_EMBALAGEM_DESPENSA", "MIGRAR_EMBALAGEM_DESPENSA", "MIGRAR_EMBALAGEM_DESPENSA"])
        expect(pending.docs).toHaveLength(0)
        expect(migrations.docs).toEqual([expect.objectContaining({ nome: PANTRY_PACKAGING_MIGRATION, resultado: result })])
    })

    it("rodar de novo não altera nada e mantém o resultado acumulado", async () => {
        legacyItem()
        legacyItem({ nome: "Ovos", quantidade: 6, unidade: "unidade" })
        const first = await migratePantryPackaging()
        const snapshot = items.snapshot()
        vi.clearAllMocks()

        const second = await migratePantryPackaging()

        expect(second).toEqual(first)
        expect(first).toEqual({ migrados: 2, mantidos: 0, mesclados: 0, propostasConvertidas: 0, codigosVazios: 0 })
        const withoutTime = (rows: typeof snapshot) => rows.map((doc) => ({ ...doc, updatedAt: null }))
        expect(withoutTime(items.snapshot())).toEqual(withoutTime(snapshot))
        expect(auditLogs.docs).toHaveLength(2)
        expect(collection.createIndex).not.toHaveBeenCalled()
        expect(collection.dropIndex).not.toHaveBeenCalled()
        expect(migrations.docs).toHaveLength(1)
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
        const kept = byId(antigo._id)!
        // 1 unidade de 1 kg + 1 unidade de 2 kg (mesmo código): embalagens somadas, vale a embalagem do mais antigo.
        expect(kept).toMatchObject({ nome: "Arroz", quantidade: 2, embalagem: "unidade", conteudoValor: 1, conteudoUnidade: "kg", marca: "Tio", categorias: ["Grãos", "Básicos"], categoriasNormalizadas: ["graos", "basicos"], versao: 1 })
        expect((kept.fotos as { key: string }[]).map((foto) => foto.key)).toEqual(["k1", "k2"])
        expect(byId(novo._id)).toBeUndefined()
        expect(auditLogs.docs.find((doc) => doc.acao === "MESCLAR_CODIGO_DESPENSA")).toMatchObject({
            entidadeId: String(antigo._id),
            dadosAnteriores: { codigoBarras: "789", itens: [expect.objectContaining({ id: String(antigo._id), quantidade: 1 }), expect.objectContaining({ id: String(novo._id), quantidade: 1, conteudoValor: 2 })] },
        })
        // A soma vem antes do índice único.
        expect(indexState.log[0]).toBe(`create:${PANTRY_BARCODE_UNIQUE_INDEX}`)
    })

    it("grupo já mesclado por outra instância (com ajuste confirmado depois): o plano antigo não sobrescreve nem apaga nada", async () => {
        const antigo = newItem({ codigoBarras: "789", quantidade: 1, createdAt: new Date("2026-01-01") })
        newItem({ codigoBarras: "789", quantidade: 2, createdAt: new Date("2026-06-01") })
        const find: Find = items.find
        let first = true
        // Esta instância lista os repetidos; antes de ela entrar na transação, a outra mescla (3) e a pessoa ajusta para 0.
        items.find = (...args: Parameters<Find>) => {
            const query = find(...args)
            if (!first || !("codigoBarras" in (args[0] ?? {})) || typeof args[0]?.codigoBarras !== "object") return query
            first = false
            return {
                ...query,
                lean: async () => {
                    const rows = await query.lean()
                    items.docs.splice(1, 1)
                    Object.assign(items.docs[0]!, { quantidade: 0, versao: 2 })
                    return rows
                },
            }
        }
        const result = await migratePantryPackaging()
        items.find = find
        expect(items.docs).toHaveLength(1)
        expect(byId(antigo._id)).toMatchObject({ quantidade: 0, versao: 2 })
        expect(result.mesclados).toBe(0)
        expect(actions()).not.toContain("MESCLAR_CODIGO_DESPENSA")
    })

    it("ajuste confirmado entre a leitura do grupo e a gravação: a soma é refeita sobre ele", async () => {
        const antigo = newItem({ codigoBarras: "789", quantidade: 1, createdAt: new Date("2026-01-01") })
        newItem({ codigoBarras: "789", quantidade: 2, createdAt: new Date("2026-06-01") })
        const find: Find = items.find
        const restore = items.restore
        let adjusted = false
        const adjust = () => Object.assign(byId(antigo._id)!, { quantidade: 5, versao: 1 })
        // A primeira leitura do grupo (dentro da transação) vê 1; logo depois o ajuste para 5 é confirmado por fora
        // (a transação desfeita desta migração não o desfaz).
        items.find = (...args: Parameters<Find>) => {
            const query = find(...args)
            if (adjusted || !(args[0] && "userId" in args[0] && "codigoBarras" in args[0])) return query
            adjusted = true
            return {
                ...query,
                lean: async () => {
                    const rows = await query.lean()
                    adjust()
                    return rows
                },
            }
        }
        items.restore = (rows) => {
            restore(rows)
            adjust()
        }
        const result = await migratePantryPackaging()
        items.find = find
        items.restore = restore
        expect(items.docs).toHaveLength(1)
        expect(byId(antigo._id)).toMatchObject({ quantidade: 7, versao: 2 })
        expect(result.mesclados).toBe(1)
    })

    it("soma não finita: os dois itens ficam como estão e a subida para com o motivo", async () => {
        legacyItem({ nome: "A", quantidade: 1e308, unidade: "unidade", codigoBarras: "789", createdAt: new Date("2026-01-01") })
        legacyItem({ nome: "B", quantidade: 1e308, unidade: "unidade", codigoBarras: "789", createdAt: new Date("2026-06-01") })
        await expect(migratePantryPackaging()).rejects.toBeInstanceOf(MergeOverflowError)
        expect(items.docs.map((doc) => doc.quantidade)).toEqual([1e308, 1e308])
        expect(actions()).not.toContain("MESCLAR_CODIGO_DESPENSA")
        expect(collection.createIndex).not.toHaveBeenCalled()
    })

    it("auditoria que falha depois da mudança não se perde: fica pendente e sai na retomada, uma vez só", async () => {
        const antigo = legacyItem({ quantidade: 1, unidade: "kg", codigoBarras: "789", createdAt: new Date("2026-01-01") })
        const novo = legacyItem({ quantidade: 1, unidade: "kg", codigoBarras: "789", createdAt: new Date("2026-06-01") })
        const create = auditLogs.create
        auditLogs.create = async () => {
            throw new Error("audit_logs fora do ar")
        }
        await expect(migratePantryPackaging()).rejects.toThrow("audit_logs fora do ar")
        auditLogs.create = create
        // As mudanças entraram, e os eventos (inclusive o do item apagado) ficaram pendentes.
        expect(byId(novo._id)).toBeUndefined()
        expect(pending.docs.map((doc) => doc.acao).sort()).toEqual(["MESCLAR_CODIGO_DESPENSA", "MIGRAR_EMBALAGEM_DESPENSA", "MIGRAR_EMBALAGEM_DESPENSA"])

        // Publicou um e caiu antes de apagar a pendência: a retomada não o duplica.
        const deleteOne = pending.deleteOne
        pending.deleteOne = async () => {
            throw new Error("caiu")
        }
        await expect(migratePantryPackaging()).rejects.toThrow("caiu")
        pending.deleteOne = deleteOne
        expect(auditLogs.docs).toHaveLength(1)

        await migratePantryPackaging()
        expect(pending.docs).toHaveLength(0)
        expect(actions().sort()).toEqual(["MESCLAR_CODIGO_DESPENSA", "MIGRAR_EMBALAGEM_DESPENSA", "MIGRAR_EMBALAGEM_DESPENSA"])
        expect(auditLogs.docs.find((doc) => doc.acao === "MESCLAR_CODIGO_DESPENSA")).toMatchObject({ entidadeId: String(antigo._id), dadosAnteriores: { itens: [expect.anything(), expect.objectContaining({ id: String(novo._id) })] } })
    })

    it("duas instâncias publicando a mesma pendência ao mesmo tempo: um evento só, com o id derivado da chave", async () => {
        const chave = "MIGRAR_EMBALAGEM_DESPENSA:abc"
        pending.seed({ chave, userId: String(ana), entidade: "ItemDespensa", entidadeId: "abc", acao: "MIGRAR_EMBALAGEM_DESPENSA", antes: { quantidade: 96, unidade: "g" }, depois: { quantidade: 1 }, criadoEm: new Date() })
        await Promise.all([flushPendingAudits(), flushPendingAudits()])
        expect(auditLogs.docs).toHaveLength(1)
        expect(String(auditLogs.docs[0]!._id)).toBe(String(auditIdOf(chave)))
        expect(auditLogs.docs[0]!.dadosNovos).toEqual({ quantidade: 1, chaveAuditoria: chave })
        expect(pending.docs).toHaveLength(0)
    })

    it("id de auditoria ocupado por outro evento: não conta como publicado e a pendência fica", async () => {
        const chave = "MIGRAR_EMBALAGEM_DESPENSA:abc"
        auditLogs.seed({ _id: auditIdOf(chave), acao: "MIGRAR_EMBALAGEM_DESPENSA", dadosNovos: { chaveAuditoria: "outra" } })
        pending.seed({ chave, userId: String(ana), entidade: "ItemDespensa", entidadeId: "abc", acao: "MIGRAR_EMBALAGEM_DESPENSA", depois: {}, criadoEm: new Date() })
        await expect(flushPendingAudits()).rejects.toThrow("já pertence a outro evento")
        expect(pending.docs).toHaveLength(1)
    })

    it("primeira subida concorrente: o índice do nome vem antes do upsert e fica um registro só", async () => {
        newItem({ nome: "Feijão" })
        const updateOne = migrations.updateOne
        // O upsert real que não enxerga o registro que a outra instância acabou de inserir: os dois tentam inserir.
        migrations.updateOne = async (filter, update, options = {}) => {
            if (!options.upsert) return updateOne(filter, update, options)
            await migrations.create({ ...(update.$setOnInsert ?? {}) })
            return { matchedCount: 0, modifiedCount: 0, upsertedCount: 1 }
        }
        const [a, b] = await Promise.all([migratePantryPackaging(), migratePantryPackaging()])
        migrations.updateOne = updateOne
        expect(migrations.docs).toHaveLength(1)
        expect(a).toEqual({ migrados: 0, mantidos: 1, mesclados: 0, propostasConvertidas: 0, codigosVazios: 0 })
        expect(b).toEqual(a)
        expect(migrations.createIndexes).toHaveBeenCalled()
    })

    it("retomada depois de falhar no índice: os itens convertidos na execução interrompida contam como migrados", async () => {
        newItem({ nome: "Feijão" })
        legacyItem()
        legacyItem({ nome: "Ovos", quantidade: 6, unidade: "unidade" })
        indexState.failCreate = true
        await expect(migratePantryPackaging()).rejects.toMatchObject({ code: 11000 })
        indexState.failCreate = false
        const result = await migratePantryPackaging()
        expect(result).toEqual({ migrados: 2, mantidos: 1, mesclados: 0, propostasConvertidas: 0, codigosVazios: 0 })
        expect(migrations.docs[0]!.resultado).toEqual(result)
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
