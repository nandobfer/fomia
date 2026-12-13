/**
 * @vitest-environment happy-dom
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { QueryClient } from "@tanstack/react-query"
import { withQuery } from "../helpers/despensa-api"
import { card, generation, httpError, receitasApi, receitasApiState, resetReceitasApi } from "../helpers/receitas-api"

/**
 * Tela Receitas: o pedido ao chef (Enter envia, Shift+Enter não; contador perto do limite; escolhas lembradas; rótulo
 * do slider; bloqueios com geração em andamento e agente indisponível) e o livro (vazio, carregando, erro com tentar
 * de novo, cards de geração e de receita, sem resultados com "Limpar filtros").
 */

const permissions = { list: [] as string[] }
vi.mock("@/lib/api", async (original) => ({ ...(await original<typeof import("@/lib/api")>()), api: receitasApi }))
vi.mock("@/lib/pusher/client", () => ({ isPusherClientAvailable: () => false, acquireChannel: vi.fn(), releaseChannel: vi.fn() }))
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }) }))
vi.mock("@nandobfer/perfix/react", () => ({ usePermissions: () => ({ can: (key: string) => permissions.list.includes(key) }) }))

const { ReceitasScreen } = await import("@/features/receitas/components/ReceitasScreen")
const { clearRecipeDrafts } = await import("@/features/receitas/drafts")
const { recipeKeys } = await import("@/features/receitas/hooks/useRecipes")

const renderScreen = () => render(withQuery(<ReceitasScreen userId="u1" />))
const field = () => screen.findByLabelText("O que você está com vontade de comer?", { selector: "textarea" }) as Promise<HTMLTextAreaElement>
const postCalls = () => receitasApiState.calls.filter((call) => call.method === "post" && call.url === "/receitas/geracoes")

describe("pedido de receita", () => {
    beforeEach(() => {
        resetReceitasApi()
        permissions.list = []
        window.localStorage.clear()
        window.history.replaceState(null, "", "/receitas")
    })
    afterEach(cleanup)

    it("Enter envia o pedido com as escolhas lembradas; Shift+Enter não envia", async () => {
        renderScreen()
        const input = await field()
        fireEvent.change(input, { target: { value: "algo com frango" } })
        fireEvent.keyDown(input, { key: "Enter", shiftKey: true })
        expect(postCalls()).toHaveLength(0)
        fireEvent.keyDown(input, { key: "Enter" })
        await waitFor(() => expect(postCalls()).toHaveLength(1))
        expect(postCalls()[0]!.body).toEqual({ texto: "algo com frango", restricoes: ["sem-gluten"], porcoes: 4, slider: 1, priorizarVencimento: false })
        await waitFor(() => expect(input.value).toBe(""))
        expect(await screen.findByText("Gerando…")).toBeTruthy()
    })

    it("as preferências mostram as escolhas lembradas e o rótulo do slider", async () => {
        renderScreen()
        fireEvent.click(await screen.findByRole("button", { name: /Preferências/ }))
        const chips = screen.getByRole("group", { name: "Restrições e preferências" })
        expect(within(chips).getByRole("button", { name: "Sem glúten" }).getAttribute("aria-pressed")).toBe("true")
        expect(within(chips).getByRole("button", { name: "Vegano" }).getAttribute("aria-pressed")).toBe("false")
        expect(screen.getByText("4 porções", { selector: "span span" })).toBeTruthy()
        fireEvent.click(screen.getByRole("button", { name: "Mais uma porção" }))
        expect(screen.getAllByText(/5 porções/).length).toBeGreaterThan(0)
        expect(screen.getAllByText("Apenas itens da despensa").length).toBeGreaterThan(0)
        expect(screen.getByRole("slider").getAttribute("aria-valuetext")).toBe("Apenas itens da despensa")
        // Área de toque de 44 px no celular: a raiz do slider (que recebe o toque) e o interruptor ampliado.
        expect(screen.getByRole("slider").closest("[data-orientation]:not([role=slider])")?.parentElement?.className).toContain("[&>[data-orientation]]:h-11")
        expect((screen.getByLabelText("Priorizar itens perto do vencimento").nextElementSibling as HTMLElement).className).toContain("before:-inset-y-2.5")
    })

    it("o rascunho é da conta: outra conta no mesmo navegador não o vê, e o logout apaga os rascunhos", async () => {
        const view = renderScreen()
        fireEvent.change(await field(), { target: { value: "sem glúten, para minha filha" } })
        await waitFor(() => expect(window.localStorage.getItem("fomia:receitas:u1:pedido")).toContain("minha filha"))
        view.unmount()

        const other = render(withQuery(<ReceitasScreen userId="u2" />))
        expect((await field()).value).toBe("")
        other.unmount()

        renderScreen()
        expect((await field()).value).toBe("sem glúten, para minha filha")
        clearRecipeDrafts()
        expect(window.localStorage.getItem("fomia:receitas:u1:pedido")).toBeNull()
    })

    it("com o catálogo relido (opção renomeada), o chip renomeado sai da seleção e não é enviado", async () => {
        const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
        render(withQuery(<ReceitasScreen userId="u1" />, client))
        fireEvent.click(await screen.findByRole("button", { name: /Preferências/ }))
        expect(screen.getByRole("button", { name: "Sem glúten" }).getAttribute("aria-pressed")).toBe("true")

        receitasApiState.options = {
            ...receitasApiState.options,
            restricoes: [
                { chave: "vegano", rotulo: "Vegano" },
                { chave: "sem-gluten", rotulo: "Sem lactose" },
            ],
            preferencias: { ...receitasApiState.options.preferencias, restricoes: [] },
        }
        await client.invalidateQueries({ queryKey: recipeKeys.options })
        const renamed = await screen.findByRole("button", { name: "Sem lactose" })
        expect(renamed.getAttribute("aria-pressed")).toBe("false")

        fireEvent.change(await field(), { target: { value: "algo leve" } })
        fireEvent.click(screen.getByRole("button", { name: "Pedir receita ao chef" }))
        await waitFor(() => expect(postCalls()).toHaveLength(1))
        expect((postCalls()[0]!.body as { restricoes: string[] }).restricoes).toEqual([])
    })

    it("mostra o contador perto do limite de 1.000 caracteres", async () => {
        renderScreen()
        const input = await field()
        fireEvent.change(input, { target: { value: "a".repeat(899) } })
        expect(screen.queryByText("899/1000")).toBeNull()
        fireEvent.change(input, { target: { value: "a".repeat(950) } })
        expect(screen.getByText("950/1000")).toBeTruthy()
    })

    it("com uma geração em andamento, enviar fica desabilitado com o motivo", async () => {
        receitasApiState.generations = [generation()]
        renderScreen()
        await screen.findByText("Gerando…")
        expect((screen.getByRole("button", { name: "Pedir receita ao chef" }) as HTMLButtonElement).disabled).toBe(true)
        expect(screen.getByText("Aguarde: o chef está preparando uma receita.")).toBeTruthy()
    })

    it("agente indisponível: aviso, envio desabilitado e o atalho só para quem vê Integrações", async () => {
        receitasApiState.options = { ...receitasApiState.options, disponivel: false, motivo: "desligado" }
        receitasApiState.recipes = [card()]
        const view = renderScreen()
        expect(await screen.findByText("O Agente Chef está indisponível no momento. Fale com quem administra o FomIA.")).toBeTruthy()
        expect((screen.getByRole("button", { name: "Pedir receita ao chef" }) as HTMLButtonElement).disabled).toBe(true)
        expect(screen.queryByRole("link", { name: "Configurar o Agente Chef" })).toBeNull()
        expect(await screen.findByRole("link", { name: /Arroz com frango/ })).toBeTruthy()
        view.unmount()

        permissions.list = ["integrations.view"]
        renderScreen()
        expect((await screen.findByRole("link", { name: "Configurar o Agente Chef" })).getAttribute("href")).toBe("/integracoes/ia?aba=agente-chef")
    })
})

describe("livro de receitas", () => {
    beforeEach(() => {
        resetReceitasApi()
        window.localStorage.clear()
        window.history.replaceState(null, "", "/receitas")
    })
    afterEach(cleanup)

    it("vazio convida a pedir a primeira receita", async () => {
        renderScreen()
        expect(await screen.findByText("Peça sua primeira receita ao chef")).toBeTruthy()
        fireEvent.click(screen.getByRole("button", { name: "Pedir uma receita" }))
        expect(document.activeElement).toBe(await field())
    })

    it("erro com tentar novamente", async () => {
        receitasApiState.errors["get /receitas"] = [httpError(500)]
        receitasApiState.recipes = [card()]
        renderScreen()
        fireEvent.click(await screen.findByRole("button", { name: "Tentar novamente" }))
        expect(await screen.findByRole("link", { name: /Arroz com frango/ })).toBeTruthy()
    })

    it("mostra o card que falhou com tentar de novo e descartar, e os cards das receitas", async () => {
        receitasApiState.generations = [generation({ id: "g9", status: "erro", erro: "O chef não conseguiu montar uma receita consistente. Tente de novo." })]
        receitasApiState.recipes = [card({ nota: 4, cozinhadaVezes: 2, ultimaVezCozinhada: "2026-12-12T15:00:00.000Z" })]
        renderScreen()
        expect(await screen.findByText("Não foi possível gerar")).toBeTruthy()
        expect(screen.getByRole("img", { name: "Nota 4 de 5" })).toBeTruthy()
        expect(screen.getByText("Cozinhada 2 vezes · última em 12/12")).toBeTruthy()
        fireEvent.click(screen.getByRole("button", { name: "Tentar novamente" }))
        await waitFor(() => expect(receitasApiState.calls.some((call) => call.method === "post" && call.url === "/receitas/geracoes/g9/tentar")).toBe(true))
    })

    it("descartar tira o card que falhou", async () => {
        receitasApiState.generations = [generation({ id: "g9", status: "erro" })]
        renderScreen()
        fireEvent.click(await screen.findByRole("button", { name: "Descartar" }))
        await waitFor(() => expect(screen.queryByText("Não foi possível gerar")).toBeNull())
        expect(receitasApiState.calls.some((call) => call.method === "delete" && call.url === "/receitas/geracoes/g9")).toBe(true)
    })

    it("filtro sem resultado com um pedido que falhou: mantém o card e oferece 'Limpar filtros'", async () => {
        window.history.replaceState(null, "", "/receitas?nota=5")
        receitasApiState.generations = [generation({ id: "g9", status: "erro" })]
        renderScreen()
        expect(await screen.findByText("Não foi possível gerar")).toBeTruthy()
        expect(screen.getByText("Nenhuma receita encontrada")).toBeTruthy()
        fireEvent.click(screen.getByRole("button", { name: "Limpar filtros" }))
        await waitFor(() => expect(window.location.search).toBe(""))
    })

    it("sem resultados para o filtro: 'Nenhuma receita encontrada' com 'Limpar filtros'", async () => {
        window.history.replaceState(null, "", "/receitas?nota=5")
        renderScreen()
        expect(await screen.findByText("Nenhuma receita encontrada")).toBeTruthy()
        receitasApiState.recipes = [card()]
        fireEvent.click(screen.getByRole("button", { name: "Limpar filtros" }))
        expect(await screen.findByRole("link", { name: /Arroz com frango/ })).toBeTruthy()
        expect(window.location.search).toBe("")
    })
})
