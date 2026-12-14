import { vi } from "vitest"
import type { CookRowDto, RecipeCardDto, RecipeContent, RecipeDetailDto, RecipeGenerationDto, RecipeOptionsDto } from "@/features/receitas/types"

/** Respostas da API das Receitas para os testes de tela (o axios do projeto é trocado por este roteador). */

export interface ReceitasApiState {
    options: RecipeOptionsDto
    generations: RecipeGenerationDto[]
    recipes: RecipeCardDto[]
    detail: RecipeDetailDto | null
    cook: CookRowDto[]
    calls: { method: string; url: string; body?: unknown }[]
    /** Erros por rota (`"get /receitas"`): o primeiro da fila é usado e removido. */
    errors: Record<string, unknown[]>
}

export const httpError = (status: number, error = "Erro", code?: string) => Object.assign(new Error(error), { isAxiosError: true, response: { status, data: { success: false, error, code } } })

export const content = (over: Partial<RecipeContent> = {}): RecipeContent => ({
    titulo: "Arroz com frango",
    descricao: "Prato único e rápido.",
    porcoes: 2,
    tempoPreparoMin: 35,
    ingredientes: [
        { id: "i1", nome: "Peito de frango", quantidade: 300, medida: "g", origem: "despensa", itemId: "item-frango", nomeItem: "Peito de frango", consumoEmbalagens: 0.3, embalagem: "bandeja", validade: "2026-12-16" },
        { id: "i2", nome: "Sal", quantidade: null, medida: "a gosto", origem: "basico", itemId: null, nomeItem: null, consumoEmbalagens: null, embalagem: null, validade: null },
        { id: "i3", nome: "Cebola", quantidade: 1, medida: "unidade", origem: "comprar", itemId: null, nomeItem: null, consumoEmbalagens: null, embalagem: null, validade: null },
    ],
    passos: [
        { numero: 1, texto: "Pique a cebola.", usa: ["i3"] },
        { numero: 2, texto: "Doure o frango com sal.", usa: ["i1", "i2"] },
    ],
    ...over,
})

export const card = (over: Partial<RecipeCardDto> = {}): RecipeCardDto => ({ id: "r1", titulo: "Arroz com frango", descricao: "Prato único.", porcoes: 2, tempoPreparoMin: 35, nota: null, cozinhadaVezes: 0, ultimaVezCozinhada: null, restricoes: [], createdAt: "2026-12-10T12:00:00.000Z", ...over })

export const detail = (over: Partial<RecipeDetailDto> = {}): RecipeDetailDto => {
    const atual = over.atual ?? content()
    const versao = { numero: 1, criadaEm: "2026-12-10T12:00:00.000Z", origem: "gerada" as const, pedidoAjuste: null, restauradaDe: null, oQueMudou: null, titulo: atual.titulo }
    return { ...card(), pedido: { texto: "", restricoes: [], porcoes: 2, slider: 1, priorizarVencimento: false }, versaoAtual: 1, atual, versao, versoes: [versao], ajuste: null, lidoEm: "2026-12-13T12:00:00.000Z", ...over }
}

export const generation = (over: Partial<RecipeGenerationDto> = {}): RecipeGenerationDto => ({ id: "g1", tipo: "criar", status: "processando", receitaId: null, erro: null, pedido: { texto: "algo leve", restricoes: [], porcoes: 2, slider: 1, priorizarVencimento: false }, ajuste: null, createdAt: "2026-12-13T12:00:00.000Z", atualizadoEm: "2026-12-13T12:00:00.000Z", ...over })

const defaultOptions = (): RecipeOptionsDto => ({
    restricoes: [
        { chave: "vegano", rotulo: "Vegano" },
        { chave: "sem-gluten", rotulo: "Sem glúten" },
    ],
    preferencias: { restricoes: ["sem-gluten"], porcoes: 4, priorizarVencimento: false },
    disponivel: true,
    motivo: null,
})

export const receitasApiState: ReceitasApiState = { options: defaultOptions(), generations: [], recipes: [], detail: null, cook: [], calls: [], errors: {} }

export function resetReceitasApi() {
    Object.assign(receitasApiState, { options: defaultOptions(), generations: [], recipes: [], detail: null, cook: [], calls: [], errors: {} })
}

const ok = (data: unknown) => ({ data: { success: true, data } })

function route(method: string, url: string, body?: unknown) {
    receitasApiState.calls.push({ method, url, ...(body !== undefined ? { body } : {}) })
    const path = url.split("?")[0]!
    const error = receitasApiState.errors[`${method} ${path}`]?.shift()
    if (error) throw error
    if (method === "get" && path === "/receitas/opcoes") return ok(receitasApiState.options)
    if (method === "get" && path === "/receitas/geracoes") return ok(receitasApiState.generations)
    if (method === "post" && path === "/receitas/geracoes") {
        const created = generation({ id: `g${receitasApiState.calls.length}`, pedido: { ...(body as RecipeGenerationDto["pedido"]), restricoes: [] } })
        receitasApiState.generations = [created, ...receitasApiState.generations]
        return ok(created)
    }
    if (method === "get" && path === "/receitas") return ok({ itens: receitasApiState.recipes, total: receitasApiState.recipes.length, proximaPagina: null })
    if (method === "get" && /\/cozinhar$/.test(path)) return ok({ versaoAtual: receitasApiState.detail?.versaoAtual ?? 1, itens: receitasApiState.cook })
    if (method === "post" && /\/cozinhar$/.test(path)) return ok({ descontados: (body as { itens: unknown[] }).itens.length, indisponiveis: [], cozinhadaVezes: 1, ultimaVezCozinhada: "2026-12-13T12:00:00.000Z" })
    if (method === "put" && /\/nota$/.test(path)) return ok({ ...card(), nota: (body as { nota: number }).nota })
    if (method === "delete" && /^\/receitas\/[^/]+$/.test(path)) return ok({ id: path.split("/")[2] })
    if (method === "get" && /^\/receitas\/[^/]+$/.test(path)) {
        if (!receitasApiState.detail) throw httpError(404, "Receita não encontrada", "NOT_FOUND")
        return ok(receitasApiState.detail)
    }
    if (method === "post" && /\/tentar$/.test(path)) return ok(generation({ id: path.split("/")[3], status: "processando" }))
    if (method === "delete" && /^\/receitas\/geracoes\//.test(path)) return ok({ id: path.split("/")[3] })
    throw new Error(`Rota não simulada: ${method} ${url}`)
}

export const receitasApi = {
    get: vi.fn(async (url: string) => route("get", url)),
    post: vi.fn(async (url: string, body?: unknown) => route("post", url, body)),
    put: vi.fn(async (url: string, body?: unknown) => route("put", url, body)),
    delete: vi.fn(async (url: string) => route("delete", url)),
}
