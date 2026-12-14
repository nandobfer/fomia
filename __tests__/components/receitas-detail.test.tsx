/**
 * @vitest-environment happy-dom
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { QueryClient } from "@tanstack/react-query"
import { withQuery } from "../helpers/despensa-api"
import { content, detail, generation, httpError, receitasApi, receitasApiState, resetReceitasApi } from "../helpers/receitas-api"

/**
 * Detalhe da receita: selos de origem, "vence em N dias", passos numerados, estrelas com rótulo, "O que mudou", ajuste
 * em andamento, a conferência do "Cozinhei" (editar, desmarcar, 409 relê) e excluir com confirmação; receita que
 * sumiu volta ao livro.
 */

const router = { push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }
vi.mock("@/lib/api", async (original) => ({ ...(await original<typeof import("@/lib/api")>()), api: receitasApi }))
vi.mock("@/lib/pusher/client", () => ({ isPusherClientAvailable: () => false, acquireChannel: vi.fn(), releaseChannel: vi.fn() }))
vi.mock("next/navigation", () => ({ useRouter: () => router }))
vi.mock("@nandobfer/perfix/react", () => ({ usePermissions: () => ({ can: () => false }) }))
vi.mock("@/features/receitas/expiry", async (original) => ({ ...(await original<typeof import("@/features/receitas/expiry")>()), todayIso: () => "2026-12-13" }))

const { RecipeDetailScreen } = await import("@/features/receitas/components/RecipeDetailScreen")
const { recipeKeys } = await import("@/features/receitas/hooks/useRecipes")

const renderDetail = () => render(withQuery(<RecipeDetailScreen userId="u1" id="r1" />))
const cookRows = () => [
    { itemId: "item-frango", ingredientes: ["Peito de frango"], nome: "Peito de frango", sugerido: 0.3, embalagem: "bandeja" as const, quantidadeAtual: 1, exibicao: "1 bandeja de 1 kg", versao: 2, indisponivel: false },
    { itemId: "item-arroz", ingredientes: ["Arroz"], nome: "Arroz", sugerido: 0.2, embalagem: "pacote" as const, quantidadeAtual: 2, exibicao: "2 pacotes de 1 kg", versao: 5, indisponivel: false },
    { itemId: "item-bacon", ingredientes: ["Bacon"], nome: "Bacon", sugerido: 0.1, embalagem: null, quantidadeAtual: null, exibicao: null, versao: null, indisponivel: true },
]
const cookPosts = () => receitasApiState.calls.filter((call) => call.method === "post" && call.url === "/receitas/r1/cozinhar")

describe("detalhe da receita", () => {
    beforeEach(() => {
        resetReceitasApi()
        receitasApiState.detail = detail()
        router.replace.mockClear()
        router.push.mockClear()
        window.localStorage.clear()
    })
    afterEach(cleanup)

    it("mostra ingredientes com origem e vencimento, e o preparo numerado", async () => {
        renderDetail()
        expect(await screen.findByRole("heading", { level: 1, name: "Arroz com frango" })).toBeTruthy()
        expect(screen.getByText("Despensa")).toBeTruthy()
        expect(screen.getByText("Básico")).toBeTruthy()
        expect(screen.getByText("Comprar")).toBeTruthy()
        expect(screen.getByText("vence em 3 dias")).toBeTruthy()
        expect(screen.getByText("300 g")).toBeTruthy()
        expect(screen.getByText("3 ingredientes · 1 para comprar")).toBeTruthy()
        expect(screen.getByText("Passo 1:")).toBeTruthy()
        expect(screen.getByText("Passo 2:")).toBeTruthy()
    })

    it("as estrelas têm rótulo e gravam a nota", async () => {
        renderDetail()
        fireEvent.click(await screen.findByRole("button", { name: "Avaliar com 4 estrelas" }))
        await waitFor(() => expect(receitasApiState.calls).toContainEqual({ method: "put", url: "/receitas/r1/nota", body: { nota: 4 } }))
        expect(screen.getByRole("button", { name: "Avaliar com 4 estrelas" }).getAttribute("aria-pressed")).toBe("true")
        expect(screen.getByRole("button", { name: "Avaliar com 1 estrela" })).toBeTruthy()
    })

    it("mostra o que mudou na versão ajustada e o ajuste em andamento", async () => {
        const versao = { numero: 2, criadaEm: "2026-12-12T12:00:00.000Z", origem: "ajuste" as const, pedidoAjuste: "mais rápido", restauradaDe: null, oQueMudou: "Tirei o forno.", titulo: "Arroz com frango" }
        receitasApiState.detail = detail({ versaoAtual: 2, versao, versoes: [versao, { ...versao, numero: 1, origem: "gerada", oQueMudou: null, pedidoAjuste: null }], ajuste: generation({ tipo: "ajustar", receitaId: "r1" }) })
        receitasApiState.generations = [generation({ tipo: "ajustar", receitaId: "r1" })]
        renderDetail()
        expect(await screen.findByText("Tirei o forno.")).toBeTruthy()
        expect(screen.getByText("O chef está ajustando a receita…")).toBeTruthy()
        await waitFor(() => expect((screen.getByRole("button", { name: "Pedir ajuste" }) as HTMLButtonElement).disabled).toBe(true))
    })

    it("sem Pusher, o ajuste que falha troca o aviso 'ajustando' pelo de falha só pela consulta periódica", async () => {
        const running = generation({ id: "g7", tipo: "ajustar", receitaId: "r1" })
        receitasApiState.detail = detail({ ajuste: running })
        receitasApiState.generations = [running]
        renderDetail()
        expect(await screen.findByText("O chef está ajustando a receita…")).toBeTruthy()
        const failed = { ...running, status: "erro" as const, erro: "O chef não conseguiu montar uma receita consistente. Tente de novo.", atualizadoEm: "2026-12-13T12:05:00.000Z" }
        receitasApiState.generations = [failed]
        receitasApiState.detail = detail({ ajuste: failed })
        expect(await screen.findByText("Não foi possível ajustar a receita. A versão atual continua valendo.", {}, { timeout: 6000 })).toBeTruthy()
        await waitFor(() => expect(screen.queryByText("O chef está ajustando a receita…")).toBeNull())
        expect(screen.getByRole("button", { name: "Tentar novamente" })).toBeTruthy()
    }, 10000)

    it("sem Pusher, aberto depois da falha: o detalhe diz 'ajustando' mas a lista de pedidos já vem em erro — mostra a falha", async () => {
        const running = generation({ id: "g8", tipo: "ajustar", receitaId: "r1" })
        const failed = { ...running, status: "erro" as const, erro: "O chef não conseguiu montar uma receita consistente. Tente de novo.", atualizadoEm: "2026-12-13T12:05:00.000Z" }
        // A primeira leitura do detalhe é de antes da falha; as seguintes já a trazem (o servidor é uma fonte só).
        receitasApiState.detail = detail({ ajuste: running })
        receitasApiState.generations = [failed]
        const original = receitasApi.get.getMockImplementation()!
        receitasApi.get.mockImplementation(async (url: string) => {
            const response = await original(url)
            if (url === "/receitas/r1") receitasApiState.detail = detail({ ajuste: failed })
            return response
        })
        renderDetail()
        expect(await screen.findByText("Não foi possível ajustar a receita. A versão atual continua valendo.")).toBeTruthy()
        await waitFor(() => expect(screen.queryByText("O chef está ajustando a receita…")).toBeNull())
        expect(screen.getByRole("button", { name: "Tentar novamente" })).toBeTruthy()
        // O detalhe é relido para trazer o estado atual da receita.
        await waitFor(() => expect(receitasApiState.calls.filter((call) => call.method === "get" && call.url === "/receitas/r1").length).toBeGreaterThanOrEqual(2))
        receitasApi.get.mockImplementation(original)
    })

    it("respostas fora de ordem: o detalhe antigo ('ajustando') chega depois da lista já em erro e as releituras da lista falham — a falha continua na tela", async () => {
        const running = generation({ id: "g6", tipo: "ajustar", receitaId: "r1" })
        const failed = { ...running, status: "erro" as const, erro: "O chef não conseguiu montar uma receita consistente. Tente de novo.", atualizadoEm: "2026-12-13T12:05:00.000Z" }
        receitasApiState.detail = detail({ ajuste: running, lidoEm: "2026-12-13T12:01:00.000Z" })
        receitasApiState.generations = [failed]
        let release!: () => void
        const gate = new Promise<void>((resolve) => (release = resolve))
        let listCalls = 0
        const original = receitasApi.get.getMockImplementation()!
        receitasApi.get.mockImplementation(async (url: string) => {
            if (url === "/receitas/r1") {
                // O detalhe leu "processando" e demora a chegar (todas as leituras dele são antigas).
                await gate
                return original(url)
            }
            if (url === "/receitas/geracoes" && ++listCalls > 1) throw httpError(503, "Indisponível")
            return original(url)
        })
        try {
            renderDetail()
            await waitFor(() => expect(listCalls).toBe(1))
            release()
            expect(await screen.findByText("Não foi possível ajustar a receita. A versão atual continua valendo.")).toBeTruthy()
            await new Promise((resolve) => setTimeout(resolve, 50))
            expect(screen.queryByText("O chef está ajustando a receita…")).toBeNull()
            expect(screen.getByRole("button", { name: "Tentar novamente" })).toBeTruthy()
        } finally {
            receitasApi.get.mockImplementation(original)
        }
    })

    it("a releitura do detalhe falhando (503) mantém a receita e a falha já confirmada pela lista na tela", async () => {
        const running = generation({ id: "g5", tipo: "ajustar", receitaId: "r1" })
        const failed = { ...running, status: "erro" as const, erro: "O chef não conseguiu montar uma receita consistente. Tente de novo.", atualizadoEm: "2026-12-13T12:05:00.000Z" }
        receitasApiState.detail = detail({ ajuste: running })
        receitasApiState.generations = [failed]
        let detailCalls = 0
        let failures = 0
        const original = receitasApi.get.getMockImplementation()!
        receitasApi.get.mockImplementation(async (url: string) => {
            if (url === "/receitas/r1" && ++detailCalls > 1) {
                failures++
                throw httpError(503, "Indisponível")
            }
            return original(url)
        })
        try {
            renderDetail()
            expect(await screen.findByText("Não foi possível ajustar a receita. A versão atual continua valendo.")).toBeTruthy()
            await waitFor(() => expect(failures).toBeGreaterThanOrEqual(3), { timeout: 6000 })
            await new Promise((resolve) => setTimeout(resolve, 50))
            expect(screen.queryByText("Não foi possível carregar a receita")).toBeNull()
            expect(screen.getByRole("heading", { level: 1, name: "Arroz com frango" })).toBeTruthy()
            expect(screen.getByText("Não foi possível ajustar a receita. A versão atual continua valendo.")).toBeTruthy()
            expect(screen.getByRole("button", { name: "Tentar novamente" })).toBeTruthy()
        } finally {
            receitasApi.get.mockImplementation(original)
        }
    }, 10000)

    it("perda de acesso (403) numa releitura tira a receita da tela, mesmo em cache", async () => {
        const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
        render(withQuery(<RecipeDetailScreen userId="u1" id="r1" />, client))
        await screen.findByRole("heading", { level: 1, name: "Arroz com frango" })
        receitasApiState.errors["get /receitas/r1"] = [httpError(403, "Sem permissão", "FORBIDDEN")]
        await client.invalidateQueries({ queryKey: recipeKeys.detail("r1") })
        expect(await screen.findByText("Você não tem mais acesso a esta receita.")).toBeTruthy()
        await waitFor(() => expect(screen.queryByRole("heading", { level: 1, name: "Arroz com frango" })).toBeNull())
        expect(screen.queryByRole("button", { name: "Cozinhei" })).toBeNull()

        // Sucesso → 403 → 503: a falha seguinte não devolve a receita do cache.
        receitasApiState.errors["get /receitas/r1"] = [httpError(503, "Indisponível"), httpError(503, "Indisponível"), httpError(503, "Indisponível")]
        await client.refetchQueries({ queryKey: recipeKeys.detail("r1") })
        await waitFor(() => expect(receitasApiState.errors["get /receitas/r1"]!.length).toBeLessThan(3))
        await new Promise((resolve) => setTimeout(resolve, 50))
        expect(screen.queryByRole("heading", { level: 1, name: "Arroz com frango" })).toBeNull()
        expect(screen.getByText("Você não tem mais acesso a esta receita.")).toBeTruthy()

        // Remontagem com o mesmo cache (sair e voltar pelo histórico) e a API ainda em 503: continua bloqueado.
        cleanup()
        receitasApiState.errors["get /receitas/r1"] = Array.from({ length: 20 }, () => httpError(503, "Indisponível"))
        render(withQuery(<RecipeDetailScreen userId="u1" id="r1" />, client))
        expect(await screen.findByText("Você não tem mais acesso a esta receita.")).toBeTruthy()
        await client.refetchQueries({ queryKey: recipeKeys.detail("r1") })
        await new Promise((resolve) => setTimeout(resolve, 50))
        expect(screen.queryByRole("heading", { level: 1, name: "Arroz com frango" })).toBeNull()

        // Só uma leitura bem-sucedida devolve a receita.
        receitasApiState.errors["get /receitas/r1"] = []
        await client.refetchQueries({ queryKey: recipeKeys.detail("r1") })
        expect(await screen.findByRole("heading", { level: 1, name: "Arroz com frango" })).toBeTruthy()
    }, 10000)

    it("404 numa releitura ainda volta ao livro", async () => {
        const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
        render(withQuery(<RecipeDetailScreen userId="u1" id="r1" />, client))
        await screen.findByRole("heading", { level: 1, name: "Arroz com frango" })
        receitasApiState.detail = null
        await client.invalidateQueries({ queryKey: recipeKeys.detail("r1") })
        await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/receitas"))
    })

    it("lista de pedidos antiga e vazia no cache não esconde a falha que o detalhe acabou de trazer; a lista é relida", async () => {
        const failed = generation({ id: "g9", tipo: "ajustar", receitaId: "r1", status: "erro", erro: "O chef não conseguiu montar uma receita consistente. Tente de novo." })
        const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity }, mutations: { retry: false } } })
        client.setQueryData(recipeKeys.generations, [])
        await new Promise((resolve) => setTimeout(resolve, 5))
        receitasApiState.detail = detail({ ajuste: failed })
        receitasApiState.generations = [failed]
        render(withQuery(<RecipeDetailScreen userId="u1" id="r1" />, client))
        expect(await screen.findByText("Não foi possível ajustar a receita. A versão atual continua valendo.")).toBeTruthy()
        expect(screen.getByRole("button", { name: "Tentar novamente" })).toBeTruthy()
        await waitFor(() => expect(receitasApiState.calls.some((call) => call.method === "get" && call.url === "/receitas/geracoes")).toBe(true))
        // Depois de relida, a lista concorda com o detalhe e o aviso continua.
        expect(await screen.findByText("Não foi possível ajustar a receita. A versão atual continua valendo.")).toBeTruthy()
    })

    it("Cozinhei: edita, desmarca e desconta só o confirmado; o item que saiu fica fora", async () => {
        receitasApiState.cook = cookRows()
        renderDetail()
        fireEvent.click(await screen.findByRole("button", { name: "Cozinhei" }))
        const dialog = await screen.findByRole("dialog")
        expect(await within(dialog).findByText("Saiu da despensa: fica fora do desconto.")).toBeTruthy()
        fireEvent.change(within(dialog).getByLabelText("Descontar", { selector: "#desconto-item-frango" }), { target: { value: "0,5" } })
        expect(within(dialog).getByText("Fica: 0,5 bandeja")).toBeTruthy()
        fireEvent.click(within(dialog).getByRole("checkbox", { name: "Descontar Arroz" }))
        fireEvent.click(within(dialog).getByRole("button", { name: "Confirmar" }))
        await waitFor(() => expect(cookPosts()).toHaveLength(1))
        expect(cookPosts()[0]!.body).toEqual({ versaoAtual: 1, itens: [{ itemId: "item-frango", versao: 2, desconto: 0.5 }] })
    })

    it("Cozinhei com a despensa mudada (409): relê a conferência e não fecha", async () => {
        receitasApiState.cook = cookRows()
        receitasApiState.errors["post /receitas/r1/cozinhar"] = [httpError(409, "A despensa mudou enquanto você conferia. Os valores foram atualizados; confira de novo.", "PANTRY_CHANGED")]
        renderDetail()
        fireEvent.click(await screen.findByRole("button", { name: "Cozinhei" }))
        const dialog = await screen.findByRole("dialog")
        fireEvent.click(await within(dialog).findByRole("button", { name: "Confirmar" }))
        await waitFor(() => expect(receitasApiState.calls.filter((call) => call.method === "get" && call.url === "/receitas/r1/cozinhar").length).toBeGreaterThanOrEqual(2))
        expect(screen.getByRole("dialog")).toBeTruthy()
    })

    it("excluir pede confirmação; receita que já sumiu volta ao livro", async () => {
        renderDetail()
        fireEvent.pointerDown(await screen.findByRole("button", { name: "Mais ações" }), { button: 0, ctrlKey: false })
        fireEvent.click(await screen.findByRole("menuitem", { name: /Excluir receita/ }))
        expect(await screen.findByText("Excluir Arroz com frango do seu livro de receitas?")).toBeTruthy()
        receitasApiState.errors["delete /receitas/r1"] = [httpError(404, "Receita não encontrada", "NOT_FOUND")]
        fireEvent.click(screen.getByRole("button", { name: "Excluir" }))
        await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/receitas"))
    })

    it("receita que não existe (ou de outra pessoa) volta ao livro", async () => {
        receitasApiState.detail = null
        renderDetail()
        await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/receitas"))
    })

    it("uma versão anterior abre só para leitura, com Restaurar", async () => {
        const v2 = { numero: 2, criadaEm: "2026-12-12T12:00:00.000Z", origem: "ajuste" as const, pedidoAjuste: "mais rápido", restauradaDe: null, oQueMudou: "x", titulo: "Arroz rápido" }
        const v1 = { numero: 1, criadaEm: "2026-12-10T12:00:00.000Z", origem: "gerada" as const, pedidoAjuste: null, restauradaDe: null, oQueMudou: null, titulo: "Arroz com frango" }
        receitasApiState.detail = detail({ versaoAtual: 2, versao: v2, versoes: [v2, v1] })
        const original = receitasApi.get.getMockImplementation()!
        receitasApi.get.mockImplementation(async (url: string) => (url === "/receitas/r1/versoes/1" ? { data: { success: true, data: { ...v1, conteudo: content() } } } : original(url)))
        renderDetail()
        fireEvent.pointerDown(await screen.findByRole("button", { name: "Mais ações" }), { button: 0, ctrlKey: false })
        fireEvent.click(await screen.findByRole("menuitem", { name: /Versões anteriores/ }))
        fireEvent.click(await screen.findByRole("button", { name: /Versão 1 · Arroz com frango/ }))
        expect(await screen.findByRole("button", { name: /Restaurar esta versão/ })).toBeTruthy()
        expect(screen.getByText("Somente leitura.")).toBeTruthy()
        receitasApi.get.mockImplementation(original)
    })
})
