import { beforeEach, describe, expect, it, vi } from "vitest"
import { Types } from "mongoose"
import { memoryModel } from "../helpers/memory-model"
import { memoryTransaction } from "../helpers/memory-transaction"
import type { RecipeContent } from "@/features/receitas/types"

/**
 * Livro de receitas e "Cozinhei": busca, ordens e filtros combinados; restaurar cria versão nova (sem apagar) e só
 * sobre a versão mostrada; nota única alterável; excluir com auditoria; receita de outra pessoa responde 404. O
 * desconto respeita a `versao` de cada item, nunca deixa saldo negativo e pode ser repetido.
 */

const recipes = memoryModel()
const generations = memoryModel()
const pantry = memoryModel()
const publishUserEvent = vi.fn<(...args: unknown[]) => Promise<undefined>>(async () => undefined)
const recordAudit = vi.fn<(...args: unknown[]) => Promise<undefined>>(async () => undefined)

vi.mock("@/lib/db", () => ({ dbConnect: vi.fn(async () => undefined) }))
vi.mock("@/lib/db/transaction", () => ({ withTransaction: memoryTransaction(recipes, pantry, generations) }))
vi.mock("@/lib/db/models/Recipe", () => ({ Recipe: recipes }))
vi.mock("@/lib/db/models/RecipeGeneration", () => ({ RecipeGeneration: generations }))
vi.mock("@/lib/db/models/PantryItem", () => ({ PantryItem: pantry }))
vi.mock("@/lib/pusher/channels", () => ({ publishUserEvent }))
vi.mock("@/lib/audit/record", () => ({ recordAudit }))
vi.mock("@/features/receitas/server/agent-settings", () => ({ loadChefAgentSettings: vi.fn(), chefAgentAvailability: vi.fn() }))
vi.mock("@/features/receitas/server/chef", () => ({ runChef: vi.fn() }))

const service = await import("@/features/receitas/server/recipes")
const cooking = await import("@/features/receitas/server/cooking")
const { recipeListFiltersSchema } = await import("@/features/receitas/schemas")

const userId = new Types.ObjectId().toHexString()
const other = new Types.ObjectId().toHexString()
const filters = (over: Record<string, unknown> = {}) => recipeListFiltersSchema.parse(over)

const ingredient = (id: string, nome: string, itemId: string | null, consumo: number | null) => ({ id, nome, quantidade: 1, medida: "", origem: itemId ? ("despensa" as const) : ("basico" as const), itemId, nomeItem: itemId ? nome : null, consumoEmbalagens: consumo, embalagem: itemId ? ("pacote" as const) : null, validade: null })
const content = (titulo: string, ingredientes = [ingredient("i1", "Sal", null, null)]): RecipeContent => ({ titulo, descricao: "", porcoes: 2, tempoPreparoMin: 20, ingredientes, passos: [{ numero: 1, texto: "Faça.", usa: ingredientes.map((row) => row.id) }] })
const seed = (titulo: string, over: Record<string, unknown> = {}, owner = userId) => {
    const atual = (over.atual as RecipeContent | undefined) ?? content(titulo)
    return recipes.seed({ userId: new Types.ObjectId(owner), titulo, tituloNormalizado: titulo.toLowerCase().normalize("NFD").replace(/\p{Diacritic}/gu, ""), restricoes: [], restricoesChaves: [], pedido: { texto: "", restricoes: [], porcoes: 2, slider: 1, priorizarVencimento: false }, versaoAtual: 1, atual, versoes: [{ numero: 1, criadaEm: new Date(), origem: "gerada", pedidoAjuste: null, restauradaDe: null, oQueMudou: null, conteudo: atual }], nota: null, cozinhadaVezes: 0, ultimaVezCozinhada: null, ...over })
}

describe("livro de receitas", () => {
    beforeEach(() => {
        for (const model of [recipes, generations, pantry]) model.reset()
        publishUserEvent.mockClear()
        recordAudit.mockClear()
    })

    it("busca por título, filtra por nota e restrições (todas) e ordena", async () => {
        seed("Bolo de cenoura", { nota: 4, restricoesChaves: ["vegano", "sem-gluten"], createdAt: new Date("2026-12-01") })
        seed("Bolo de chocolate", { nota: 5, restricoesChaves: ["vegano"], createdAt: new Date("2026-12-02") })
        seed("Feijão tropeiro", { nota: null, createdAt: new Date("2026-12-03") })
        seed("Bolo alheio", {}, other)

        const titles = async (over: Record<string, unknown>) => (await service.listRecipes(userId, filters(over))).itens.map((row) => row.titulo)
        expect(await titles({})).toEqual(["Feijão tropeiro", "Bolo de chocolate", "Bolo de cenoura"])
        expect(await titles({ ordem: "avaliadas" })).toEqual(["Bolo de chocolate", "Bolo de cenoura", "Feijão tropeiro"])
        expect(await titles({ busca: "BOLO" })).toEqual(["Bolo de chocolate", "Bolo de cenoura"])
        expect(await titles({ busca: "feijao" })).toEqual(["Feijão tropeiro"])
        expect(await titles({ nota: "sem" })).toEqual(["Feijão tropeiro"])
        expect(await titles({ nota: "5" })).toEqual(["Bolo de chocolate"])
        expect(await titles({ nota: "4", restricoes: ["vegano", "sem-gluten"] })).toEqual(["Bolo de cenoura"])
        expect(await titles({ busca: "bolo", nota: "3" })).toEqual(["Bolo de chocolate", "Bolo de cenoura"])
    })

    it("pagina de 24 em 24", async () => {
        for (let index = 0; index < 30; index++) seed(`Receita ${index}`, { createdAt: new Date(2026, 0, index + 1) })
        const first = await service.listRecipes(userId, filters())
        expect(first).toMatchObject({ total: 30, proximaPagina: 1 })
        expect(first.itens).toHaveLength(24)
        const second = await service.listRecipes(userId, filters({ pagina: 1 }))
        expect(second.itens).toHaveLength(6)
        expect(second.proximaPagina).toBeNull()
    })

    it("restaurar cria uma versão nova com aquele conteúdo, sem apagar; versão antiga na tela responde 409", async () => {
        const recipe = seed("Arroz", { versaoAtual: 2 })
        await recipes.updateOne({ _id: recipe._id }, { $set: { atual: content("Arroz rápido"), titulo: "Arroz rápido" }, $push: { versoes: { numero: 2, criadaEm: new Date(), origem: "ajuste", pedidoAjuste: "rápido", restauradaDe: null, oQueMudou: "x", conteudo: content("Arroz rápido") } } })
        await expect(service.restoreRecipeVersion(userId, String(recipe._id), 1, 1)).rejects.toMatchObject({ status: 409, code: "RECIPE_CHANGED" })
        const detail = await service.restoreRecipeVersion(userId, String(recipe._id), 1, 2)
        expect(detail).toMatchObject({ versaoAtual: 3, titulo: "Arroz", versao: { origem: "restaurada", restauradaDe: 1 } })
        expect(detail.versoes.map((version) => version.numero)).toEqual([3, 2, 1])
        expect(recordAudit).toHaveBeenCalledWith(expect.objectContaining({ acao: "RESTAURAR_VERSAO_RECEITA" }))
        expect((await service.getRecipeVersion(userId, String(recipe._id), 2)).conteudo.titulo).toBe("Arroz rápido")
    })

    it("restaurar com ajuste em andamento responde 409", async () => {
        const recipe = seed("Arroz")
        generations.seed({ userId: new Types.ObjectId(userId), receitaId: recipe._id, status: "processando", tipo: "ajustar" })
        await expect(service.restoreRecipeVersion(userId, String(recipe._id), 1, 1)).rejects.toMatchObject({ code: "RECIPE_ADJUST_IN_PROGRESS" })
    })

    it("a nota é uma só por receita e pode ser alterada", async () => {
        const recipe = seed("Arroz")
        await service.rateRecipe(userId, String(recipe._id), 3)
        const card = await service.rateRecipe(userId, String(recipe._id), 5)
        expect(card.nota).toBe(5)
        expect(recipes.docs[0]!.nota).toBe(5)
        expect(recordAudit).toHaveBeenCalledTimes(2)
    })

    it("excluir apaga a receita (versões e nota), os pedidos dela (com falha e em andamento) e audita", async () => {
        const recipe = seed("Arroz", { nota: 4 })
        generations.seed({ userId: new Types.ObjectId(userId), receitaId: recipe._id, status: "processando", tipo: "ajustar" })
        generations.seed({ userId: new Types.ObjectId(userId), receitaId: recipe._id, status: "erro", tipo: "ajustar" })
        const outro = generations.seed({ userId: new Types.ObjectId(userId), receitaId: null, status: "erro", tipo: "criar" })
        await service.deleteRecipe(userId, String(recipe._id))
        expect(recipes.docs).toHaveLength(0)
        expect(generations.docs.map((row) => String(row._id))).toEqual([String(outro._id)])
        expect(recordAudit).toHaveBeenCalledWith(expect.objectContaining({ acao: "EXCLUIR_RECEITA" }))
        await expect(service.getRecipe(userId, String(recipe._id))).rejects.toMatchObject({ status: 404 })
    })

    it("receita de outra pessoa (ou id inválido) responde 404 em todas as operações", async () => {
        const id = String(seed("Alheia", {}, other)._id)
        const attempts = [
            service.getRecipe(userId, id),
            service.getRecipeVersion(userId, id, 1),
            service.restoreRecipeVersion(userId, id, 1, 1),
            service.rateRecipe(userId, id, 4),
            service.deleteRecipe(userId, id),
            cooking.getCookReview(userId, id),
            cooking.cookRecipe(userId, id, { versaoAtual: 1, itens: [] }),
            service.getRecipe(userId, "nao-e-id"),
        ]
        for (const attempt of attempts) await expect(attempt).rejects.toMatchObject({ status: 404 })
        expect(recipes.docs[0]).toMatchObject({ nota: null })
    })
})

describe("Cozinhei esta receita", () => {
    const setup = () => {
        const arroz = pantry.seed({ userId: new Types.ObjectId(userId), nome: "Arroz", quantidade: 1, embalagem: "pacote", conteudoValor: 1, conteudoUnidade: "kg", versao: 3 })
        const feijao = pantry.seed({ userId: new Types.ObjectId(userId), nome: "Feijão", quantidade: 0.2, embalagem: "pacote", conteudoValor: 1, conteudoUnidade: "kg", versao: 1 })
        const removido = new Types.ObjectId().toHexString()
        const recipe = seed("Baião", { atual: content("Baião", [ingredient("i1", "Arroz", String(arroz._id), 0.3), ingredient("i2", "Feijão", String(feijao._id), 0.5), ingredient("i3", "Bacon", removido, 0.1), ingredient("i4", "Sal", null, null)]) })
        return { arroz, feijao, removido, id: String(recipe._id) }
    }

    beforeEach(() => {
        for (const model of [recipes, generations, pantry]) model.reset()
        recordAudit.mockClear()
    })

    it("a conferência traz os itens da despensa com o sugerido; o item removido aparece indisponível", async () => {
        const { arroz, removido, id } = setup()
        const review = await cooking.getCookReview(userId, id)
        expect(review.versaoAtual).toBe(1)
        const rows = review.itens
        expect(rows.map((row) => row.nome)).toEqual(["Arroz", "Feijão", "Bacon"])
        expect(rows[0]).toMatchObject({ itemId: String(arroz._id), sugerido: 0.3, versao: 3, exibicao: "1 pacote de 1 kg", indisponivel: false })
        expect(rows[2]).toMatchObject({ itemId: removido, indisponivel: true, versao: null })
    })

    it("desconta só o confirmado, para em 0 (Em falta) e conta mais uma vez; pode repetir", async () => {
        const { arroz, feijao, id } = setup()
        const result = await cooking.cookRecipe(userId, id, { versaoAtual: 1, itens: [{ itemId: String(arroz._id), versao: 3, desconto: 0.25 }, { itemId: String(feijao._id), versao: 1, desconto: 0.5 }] })
        expect(result).toMatchObject({ descontados: 2, cozinhadaVezes: 1, indisponiveis: [] })
        expect(pantry.docs.find((row) => row.nome === "Arroz")).toMatchObject({ quantidade: 0.75, versao: 4 })
        expect(pantry.docs.find((row) => row.nome === "Feijão")).toMatchObject({ quantidade: 0, versao: 2 })
        expect(recordAudit).toHaveBeenCalledWith(expect.objectContaining({ acao: "COZINHAR_RECEITA" }))

        const again = await cooking.cookRecipe(userId, id, { versaoAtual: 1, itens: [] })
        expect(again).toMatchObject({ descontados: 0, cozinhadaVezes: 2 })
        expect(pantry.docs.find((row) => row.nome === "Arroz")).toMatchObject({ quantidade: 0.75 })
    })

    it("item alterado depois da conferência: 409 e nada é gravado", async () => {
        const { arroz, feijao, id } = setup()
        await expect(cooking.cookRecipe(userId, id, { versaoAtual: 1, itens: [{ itemId: String(feijao._id), versao: 1, desconto: 0.1 }, { itemId: String(arroz._id), versao: 2, desconto: 0.3 }] })).rejects.toMatchObject({ status: 409, code: "PANTRY_CHANGED" })
        expect(pantry.docs.find((row) => row.nome === "Feijão")).toMatchObject({ quantidade: 0.2, versao: 1 })
        expect(recipes.docs[0]).toMatchObject({ cozinhadaVezes: 0 })
    })

    it("conferência de uma versão antiga da receita: 409 RECIPE_CHANGED e nada é descontado nem contado", async () => {
        const { arroz, id } = setup()
        await recipes.updateOne({ _id: new Types.ObjectId(id) }, { $set: { versaoAtual: 2 } })
        await expect(cooking.cookRecipe(userId, id, { versaoAtual: 1, itens: [{ itemId: String(arroz._id), versao: 3, desconto: 0.2 }] })).rejects.toMatchObject({ status: 409, code: "RECIPE_CHANGED" })
        expect(pantry.docs.find((row) => row.nome === "Arroz")).toMatchObject({ quantidade: 1, versao: 3 })
        expect(recipes.docs[0]).toMatchObject({ cozinhadaVezes: 0 })
        expect((await cooking.getCookReview(userId, id)).versaoAtual).toBe(2)
    })

    it("item removido fica fora do desconto e é avisado; item que não é da receita é recusado", async () => {
        const { removido, id } = setup()
        expect(await cooking.cookRecipe(userId, id, { versaoAtual: 1, itens: [{ itemId: removido, versao: 0, desconto: 1 }] })).toMatchObject({ descontados: 0, indisponiveis: ["Bacon"] })
        await expect(cooking.cookRecipe(userId, id, { versaoAtual: 1, itens: [{ itemId: new Types.ObjectId().toHexString(), versao: 0, desconto: 1 }] })).rejects.toMatchObject({ status: 400 })
    })
})
