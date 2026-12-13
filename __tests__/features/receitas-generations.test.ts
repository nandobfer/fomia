import { beforeEach, describe, expect, it, vi } from "vitest"
import { Types } from "mongoose"
import { memoryModel } from "../helpers/memory-model"
import { memoryTransaction } from "../helpers/memory-transaction"
import type { RecipeContent } from "@/features/receitas/types"

/**
 * Pedidos ao Agente Chef: 202 e a receita criada em segundo plano, uma geração por vez por pessoa (o índice único
 * parcial recusa a segunda), card com falha que não bloqueia, tentar de novo e descartar, agente desligado no meio,
 * geração parada, ajuste que cria versão, ajuste sobre receita excluída e as preferências lembradas.
 */

const generations = memoryModel({ unique: [(doc) => (doc.status === "processando" ? String(doc.userId) : null)] })
const recipes = memoryModel()
const preferences = memoryModel()
const pantry = memoryModel()
const tasks: (() => Promise<unknown>)[] = []
const publishUserEvent = vi.fn<(...args: unknown[]) => Promise<undefined>>(async () => undefined)
const recordAudit = vi.fn<(...args: unknown[]) => Promise<undefined>>(async () => undefined)
const availability = vi.fn(async () => ({ available: true, reason: null as string | null }))
const runChef = vi.fn()
const restricoes = [
    { chave: "vegano", rotulo: "Vegano" },
    { chave: "sem-gluten", rotulo: "Sem glúten" },
]

vi.mock("@/lib/db", () => ({ dbConnect: vi.fn(async () => undefined) }))
vi.mock("@/lib/db/transaction", () => ({ withTransaction: memoryTransaction(generations, recipes, preferences) }))
vi.mock("@/lib/db/models/RecipeGeneration", () => ({ RecipeGeneration: generations }))
vi.mock("@/lib/db/models/Recipe", () => ({ Recipe: recipes }))
vi.mock("@/lib/db/models/RecipePreference", () => ({ RecipePreference: preferences }))
vi.mock("@/lib/db/models/PantryItem", () => ({ PantryItem: pantry }))
vi.mock("@/lib/after-response", () => ({ runAfterResponse: (_label: string, task: () => Promise<unknown>) => void tasks.push(task) }))
vi.mock("@/lib/pusher/channels", () => ({ publishUserEvent }))
vi.mock("@/lib/audit/record", () => ({ recordAudit }))
vi.mock("@/features/receitas/server/agent-settings", () => ({
    loadChefAgentSettings: async () => ({ settings: { enabled: true, provider: "gemini", model: "m", agent: null, variant: null, temperature: null, maxOutputTokens: null, fallbacks: [], instrucoes: "", restricoes }, isDefault: false }),
    chefAgentAvailability: () => availability(),
}))
vi.mock("@/features/receitas/server/chef", () => ({ runChef: (input: unknown) => runChef(input) }))

const service = await import("@/features/receitas/server/generations")
const { getRecipeOptions } = await import("@/features/receitas/server/preferences")
const { deleteRecipe } = await import("@/features/receitas/server/recipes")

const userId = new Types.ObjectId().toHexString()
const runTasks = async () => {
    while (tasks.length) await tasks.shift()!()
}
const content = (over: Partial<RecipeContent> = {}): RecipeContent => ({
    titulo: "Arroz soltinho",
    descricao: "Simples.",
    porcoes: 2,
    tempoPreparoMin: 25,
    ingredientes: [{ id: "i1", nome: "Sal", quantidade: null, medida: "a gosto", origem: "basico", itemId: null, nomeItem: null, consumoEmbalagens: null, embalagem: null, validade: null }],
    passos: [{ numero: 1, texto: "Tempere com sal.", usa: ["i1"] }],
    ...over,
})
const request = (over: Record<string, unknown> = {}) => ({ texto: "algo leve", restricoes: ["vegano"], porcoes: 3, slider: 2, priorizarVencimento: true, ...over })
const seedRecipe = (over: Record<string, unknown> = {}) =>
    recipes.seed({ userId: new Types.ObjectId(userId), titulo: "Arroz soltinho", tituloNormalizado: "arroz soltinho", restricoes: [], restricoesChaves: [], pedido: { texto: "", restricoes: [], porcoes: 2, slider: 1, priorizarVencimento: false }, versaoAtual: 1, atual: content(), versoes: [{ numero: 1, criadaEm: new Date(), origem: "gerada", pedidoAjuste: null, restauradaDe: null, oQueMudou: null, conteudo: content() }], nota: null, cozinhadaVezes: 0, ultimaVezCozinhada: null, ...over })

describe("pedidos ao Agente Chef", () => {
    beforeEach(() => {
        for (const model of [generations, recipes, preferences, pantry]) model.reset()
        tasks.length = 0
        publishUserEvent.mockClear()
        recordAudit.mockClear()
        runChef.mockReset()
        availability.mockImplementation(async () => ({ available: true, reason: null }))
    })

    it("responde na hora em `processando` e cria a receita em segundo plano, com aviso e auditoria", async () => {
        const dto = await service.startRecipeGeneration(userId, request())
        expect(dto).toMatchObject({ tipo: "criar", status: "processando", pedido: { porcoes: 3, slider: 2, restricoes: [{ chave: "vegano", rotulo: "Vegano" }] } })
        expect(recipes.docs).toHaveLength(0)

        runChef.mockResolvedValue({ kind: "receita", receita: content({ porcoes: 3 }), oQueMudou: null, tentativas: 1 })
        await runTasks()
        expect(generations.docs).toHaveLength(0)
        expect(recipes.docs).toHaveLength(1)
        expect(recipes.docs[0]).toMatchObject({ versaoAtual: 1, restricoesChaves: ["vegano"], tituloNormalizado: "arroz soltinho" })
        expect(publishUserEvent).toHaveBeenCalledWith(userId, "receitas-geracao-atualizada", { id: dto.id, status: "pronta", receitaId: String(recipes.docs[0]!._id) })
        expect(recordAudit).toHaveBeenCalledWith(expect.objectContaining({ acao: "GERAR_RECEITA" }))
    })

    it("um segundo pedido em andamento é recusado com 409", async () => {
        await service.startRecipeGeneration(userId, request())
        await expect(service.startRecipeGeneration(userId, request())).rejects.toMatchObject({ status: 409, code: "RECIPE_GENERATION_BUSY" })
        expect(generations.docs).toHaveLength(1)
    })

    it("falha vira card de erro sem salvar nada; não bloqueia um pedido novo; tentar de novo refaz o mesmo pedido", async () => {
        const dto = await service.startRecipeGeneration(userId, request())
        runChef.mockResolvedValue({ kind: "erro", motivo: "x", tentativas: 3 })
        await runTasks()
        expect(recipes.docs).toHaveLength(0)
        expect(generations.docs[0]).toMatchObject({ status: "erro", erro: "O chef não conseguiu montar uma receita consistente. Tente de novo." })

        const other = await service.startRecipeGeneration(userId, request({ texto: "outra" }))
        await expect(service.retryRecipeGeneration(userId, dto.id)).rejects.toMatchObject({ code: "RECIPE_GENERATION_BUSY" })
        runChef.mockResolvedValue({ kind: "receita", receita: content({ porcoes: 3 }), oQueMudou: null, tentativas: 1 })
        await runTasks()
        expect(generations.docs.map((row) => String(row._id))).toEqual([dto.id])
        expect(other.id).not.toBe(dto.id)

        const retried = await service.retryRecipeGeneration(userId, dto.id)
        expect(retried).toMatchObject({ status: "processando", pedido: { texto: "algo leve" } })
        await runTasks()
        expect(recipes.docs).toHaveLength(2)
    })

    it("descartar apaga só o pedido que falhou; em andamento, não", async () => {
        const dto = await service.startRecipeGeneration(userId, request())
        await expect(service.discardRecipeGeneration(userId, dto.id)).rejects.toMatchObject({ status: 409 })
        runChef.mockResolvedValue({ kind: "erro", motivo: "x", tentativas: 3 })
        await runTasks()
        await service.discardRecipeGeneration(userId, dto.id)
        expect(generations.docs).toHaveLength(0)
    })

    it("agente indisponível: o pedido é recusado; desligado no meio, a geração termina em erro sem chamar o chef", async () => {
        availability.mockResolvedValueOnce({ available: false, reason: "desligado" })
        await expect(service.startRecipeGeneration(userId, request())).rejects.toMatchObject({ status: 409, code: "RECIPE_AGENT_UNAVAILABLE" })

        await service.startRecipeGeneration(userId, request())
        availability.mockResolvedValueOnce({ available: false, reason: "desligado" })
        await runTasks()
        expect(runChef).not.toHaveBeenCalled()
        expect(generations.docs[0]).toMatchObject({ status: "erro", erro: "O Agente Chef está indisponível no momento. Fale com quem administra o FomIA." })
    })

    it("geração parada há mais de 15 min vira erro na leitura e libera um pedido novo", async () => {
        await service.startRecipeGeneration(userId, request(), new Date("2026-12-13T10:00:00Z"))
        const list = await service.listRecipeGenerations(userId, new Date("2026-12-13T10:20:00Z"))
        expect(list[0]).toMatchObject({ status: "erro" })
        await expect(service.startRecipeGeneration(userId, request(), new Date("2026-12-13T10:21:00Z"))).resolves.toMatchObject({ status: "processando" })
    })

    it("o ajuste cria uma versão nova com o que mudou; versão divergente responde 409", async () => {
        const recipe = seedRecipe()
        await expect(service.startRecipeAdjustment(userId, String(recipe._id), { texto: "mais rápido", versaoAtual: 2 })).rejects.toMatchObject({ status: 409, code: "RECIPE_CHANGED" })
        await service.startRecipeAdjustment(userId, String(recipe._id), { texto: "mais rápido", versaoAtual: 1 })
        runChef.mockResolvedValue({ kind: "receita", receita: content({ titulo: "Arroz rápido", tempoPreparoMin: 15 }), oQueMudou: "Menos tempo.", tentativas: 1 })
        await runTasks()
        const row = recipes.docs[0] as unknown as { versaoAtual: number; titulo: string; versoes: { numero: number; origem: string; oQueMudou: string | null; pedidoAjuste: string | null }[] }
        expect(row.versaoAtual).toBe(2)
        expect(row.titulo).toBe("Arroz rápido")
        expect(row.versoes.map((version) => version.numero)).toEqual([1, 2])
        expect(row.versoes[1]).toMatchObject({ origem: "ajuste", oQueMudou: "Menos tempo.", pedidoAjuste: "mais rápido" })
        expect(runChef).toHaveBeenCalledWith(expect.objectContaining({ tipo: "ajustar", ajuste: { receita: expect.objectContaining({ titulo: "Arroz soltinho" }), texto: "mais rápido" } }))
    })

    it("ajuste com falha mantém a versão atual; a receita restaurada no meio faz o ajuste falhar sem gravar", async () => {
        const recipe = seedRecipe()
        await service.startRecipeAdjustment(userId, String(recipe._id), { texto: "sem cebola", versaoAtual: 1 })
        await recipes.updateOne({ _id: recipe._id }, { $set: { versaoAtual: 2 } })
        runChef.mockResolvedValue({ kind: "receita", receita: content({ titulo: "Outro" }), oQueMudou: "x", tentativas: 1 })
        await runTasks()
        expect(recipes.docs[0]).toMatchObject({ versaoAtual: 2, titulo: "Arroz soltinho" })
        expect(generations.docs[0]).toMatchObject({ status: "erro", tipo: "ajustar" })
    })

    it("ajuste sobre receita excluída no meio é descartado", async () => {
        const recipe = seedRecipe()
        await service.startRecipeAdjustment(userId, String(recipe._id), { texto: "sem cebola", versaoAtual: 1 })
        recipes.reset()
        await runTasks()
        expect(runChef).not.toHaveBeenCalled()
        expect(generations.docs).toHaveLength(0)
    })

    it("lembra restrições, porções e vencimento; a restrição removida pelo admin sai da seleção", async () => {
        await service.startRecipeGeneration(userId, request({ restricoes: ["vegano", "sem-gluten", "apagada"], porcoes: 4 }))
        const options = await getRecipeOptions(userId)
        expect(options.preferencias).toEqual({ restricoes: ["vegano", "sem-gluten"], porcoes: 4, priorizarVencimento: true })
        await preferences.updateOne({}, { $set: { restricoes: [{ chave: "vegano", rotulo: "Vegano" }, { chave: "sumiu", rotulo: "Sumiu" }] } })
        expect((await getRecipeOptions(userId)).preferencias.restricoes).toEqual(["vegano"])
    })

    it("a restrição renomeada pelo admin sai da seleção lembrada, sem mudar a receita antiga", async () => {
        await service.startRecipeGeneration(userId, request({ restricoes: ["sem-gluten"] }))
        runChef.mockResolvedValue({ kind: "receita", receita: content({ porcoes: 3 }), oQueMudou: null, tentativas: 1 })
        await runTasks()
        restricoes[1] = { chave: "sem-gluten", rotulo: "Sem lactose" }
        try {
            expect((await getRecipeOptions(userId)).preferencias.restricoes).toEqual([])
            expect(recipes.docs[0]).toMatchObject({ restricoes: [{ chave: "sem-gluten", rotulo: "Sem glúten" }] })
        } finally {
            restricoes[1] = { chave: "sem-gluten", rotulo: "Sem glúten" }
        }
    })

    it("falha ao gravar as preferências desfaz a reserva: nada agendado e um pedido novo segue livre", async () => {
        const original = preferences.updateOne
        preferences.updateOne = async () => {
            throw new Error("falha no banco")
        }
        try {
            await expect(service.startRecipeGeneration(userId, request())).rejects.toThrow("falha no banco")
        } finally {
            preferences.updateOne = original
        }
        expect(generations.docs).toHaveLength(0)
        expect(tasks).toHaveLength(0)
        await expect(service.startRecipeGeneration(userId, request())).resolves.toMatchObject({ status: "processando" })
    })

    it("falha ao limpar o ajuste anterior desfaz a reserva do ajuste", async () => {
        const recipe = seedRecipe()
        const original = generations.deleteMany
        generations.deleteMany = async () => {
            throw new Error("falha no banco")
        }
        try {
            await expect(service.startRecipeAdjustment(userId, String(recipe._id), { texto: "x", versaoAtual: 1 })).rejects.toThrow("falha no banco")
        } finally {
            generations.deleteMany = original
        }
        expect(generations.docs).toHaveLength(0)
        expect(tasks).toHaveLength(0)
    })

    it("agente desligado enquanto o chef responde: a resposta é descartada e o pedido termina em erro", async () => {
        await service.startRecipeGeneration(userId, request())
        runChef.mockImplementation(async () => {
            availability.mockResolvedValue({ available: false, reason: "desligado" })
            return { kind: "receita", receita: content({ porcoes: 3 }), oQueMudou: null, tentativas: 1 }
        })
        await runTasks()
        expect(runChef).toHaveBeenCalledTimes(1)
        expect(recipes.docs).toHaveLength(0)
        expect(generations.docs[0]).toMatchObject({ status: "erro", erro: "O Agente Chef está indisponível no momento. Fale com quem administra o FomIA." })
    })

    it("receita excluída depois que o ajuste a leu: nenhum pedido órfão e nada gravado", async () => {
        const recipe = seedRecipe()
        await service.startRecipeAdjustment(userId, String(recipe._id), { texto: "sem cebola", versaoAtual: 1 })
        runChef.mockImplementation(async () => {
            await deleteRecipe(userId, String(recipe._id))
            return { kind: "receita", receita: content({ titulo: "Outro" }), oQueMudou: "x", tentativas: 1 }
        })
        await runTasks()
        expect(recipes.docs).toHaveLength(0)
        expect(generations.docs).toHaveLength(0)
        expect(await service.listRecipeGenerations(userId)).toEqual([])
    })

    it("pedido de outra pessoa responde 404", async () => {
        const dto = await service.startRecipeGeneration(userId, request())
        const other = new Types.ObjectId().toHexString()
        await expect(service.retryRecipeGeneration(other, dto.id)).rejects.toMatchObject({ status: 404 })
        await expect(service.discardRecipeGeneration(other, dto.id)).rejects.toMatchObject({ status: 404 })
        await expect(service.startRecipeAdjustment(other, String(seedRecipe()._id), { texto: "x", versaoAtual: 1 })).rejects.toMatchObject({ status: 404 })
    })
})
