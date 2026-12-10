/**
 * @vitest-environment happy-dom
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { framerMotionMock } from "../helpers/framer-motion"
import { fakeApi, fakeApiState, pantryItem, resetFakeApi, withQuery } from "../helpers/despensa-api"

vi.mock("framer-motion", () => framerMotionMock())
/** A tremida de erro (`shakeOnError`) é conferida pela chamada; o movimento em si fica no teste dos helpers. */
const feedback = vi.hoisted(() => ({ shake: vi.fn() }))
vi.mock("@/components/motion/useShake", () => ({ useShake: () => [{ current: null }, feedback.shake], usePulse: () => [{ current: null }, () => undefined] }))
vi.mock("@/lib/api", async (original) => ({ ...(await original<typeof import("@/lib/api")>()), api: fakeApi }))

const { PantryList, PANTRY_STICKY_CLASS } = await import("@/features/despensa/components/PantryList")

const ITEMS = [
    pantryItem({ id: "a", nome: "Arroz", quantidade: 2, embalagem: "pacote", conteudoValor: 5, conteudoUnidade: "kg", categorias: ["Grãos"], marca: "Tio" }),
    pantryItem({ id: "f", nome: "Feijão", quantidade: 0, embalagem: "pacote", conteudoValor: 1, conteudoUnidade: "kg", categorias: ["graos"] }),
    pantryItem({ id: "l", nome: "Leite", quantidade: 1, embalagem: "caixa", conteudoValor: 1, conteudoUnidade: "l", categorias: ["Laticínios", "Grãos"] }),
    pantryItem({ id: "v", nome: "Vela", quantidade: 3, embalagem: "unidade", conteudoValor: null, conteudoUnidade: null, categorias: [] }),
]
const renderList = () => render(withQuery(<PantryList />))
const groupTrigger = (name: RegExp) => screen.getByRole("button", { name })
const itemUrls = () => fakeApiState.calls.filter((call) => call.method === "get" && call.url.startsWith("/despensa/itens")).map((call) => call.url)
const notFound = () => Object.assign(new Error("404"), { isAxiosError: true, response: { status: 404, data: { success: false, error: "Item não encontrado" } } })
const serverError = () => Object.assign(new Error("500"), { isAxiosError: true, response: { status: 500, data: { success: false, error: "Falha no servidor" } } })

describe("Lista da despensa", () => {
    beforeEach(() => {
        resetFakeApi()
        feedback.shake.mockReset()
        fakeApiState.items = ITEMS
        fakeApiState.categories = ["Grãos", "Laticínios"]
    })
    afterEach(cleanup)

    it("agrupa pela primeira categoria, com contagem, Sem categoria no fim e Em falta esmaecido no fim do grupo", async () => {
        renderList()
        expect(await screen.findByText("4 itens")).toBeTruthy()
        const triggers = screen.getAllByRole("button", { name: /·/ }).map((button) => button.textContent)
        expect(triggers).toEqual(["Grãos · 2", "Laticínios · 1", "Sem categoria · 1"])
        const rows = screen.getAllByRole("button", { name: /^Abrir / })
        expect(rows.map((row) => row.getAttribute("aria-label"))).toEqual(["Abrir Arroz", "Abrir Feijão", "Abrir Leite", "Abrir Vela"])
        const feijao = screen.getByRole("button", { name: "Abrir Feijão" })
        expect(feijao.getAttribute("data-out-of-stock")).toBe("true")
        expect(feijao.className).toContain("opacity-60")
        expect(within(feijao).getByText("Em falta")).toBeTruthy()
        expect(feijao.className).toContain("min-h-11")
        // Embalagens × conteúdo, sem achatar no total.
        expect(within(screen.getByRole("button", { name: "Abrir Arroz" })).getByText("2 pacotes de 5 kg · Tio")).toBeTruthy()
        expect(within(screen.getByRole("button", { name: "Abrir Leite" })).getByText("1 caixa de 1 L")).toBeTruthy()
        expect(within(screen.getByRole("button", { name: "Abrir Vela" })).getByText("3 unidades")).toBeTruthy()
    })

    it("grupos recolhem e expandem; com filtro todos abrem", async () => {
        renderList()
        await screen.findByText("4 itens")
        fireEvent.click(groupTrigger(/^Grãos ·/))
        await waitFor(() => expect(screen.queryByRole("button", { name: "Abrir Arroz" })).toBeNull())
        fireEvent.click(groupTrigger(/^Grãos ·/))
        expect(await screen.findByRole("button", { name: "Abrir Arroz" })).toBeTruthy()
        fireEvent.click(groupTrigger(/^Grãos ·/))
        await waitFor(() => expect(screen.queryByRole("button", { name: "Abrir Arroz" })).toBeNull())
        fireEvent.click(screen.getByRole("button", { name: "Laticínios", pressed: false }))
        expect(await screen.findByRole("button", { name: "Abrir Arroz" })).toBeTruthy()
    })

    it("chips: seleção múltipla e Todas limpa", async () => {
        renderList()
        await screen.findByText("4 itens")
        expect(screen.getByRole("button", { name: "Todas" }).getAttribute("aria-pressed")).toBe("true")
        fireEvent.click(screen.getByRole("button", { name: "Grãos" }))
        fireEvent.click(screen.getByRole("button", { name: "Laticínios" }))
        await waitFor(() => expect(itemUrls()).toContain("/despensa/itens?categorias=Gr%C3%A3os&categorias=Latic%C3%ADnios"))
        expect(screen.getByRole("button", { name: "Todas" }).getAttribute("aria-pressed")).toBe("false")
        fireEvent.click(screen.getByRole("button", { name: "Todas" }))
        expect(screen.getByRole("button", { name: "Grãos" }).getAttribute("aria-pressed")).toBe("false")
    })

    it("sem categorias cadastradas, os chips não aparecem; a busca fica presa ao topo", async () => {
        fakeApiState.categories = []
        renderList()
        await screen.findByText("4 itens")
        expect(screen.queryByRole("group", { name: "Filtrar por categorias" })).toBeNull()
        expect(PANTRY_STICKY_CLASS).toContain("sticky")
        expect(PANTRY_STICKY_CLASS).toContain("top-16")
        expect(PANTRY_STICKY_CLASS).toContain("lg:top-0")
    })

    it("Nenhum item encontrado com filtro; despensa vazia sem filtro", async () => {
        fakeApiState.items = []
        renderList()
        expect(await screen.findByText("Sua despensa está vazia")).toBeTruthy()
        fireEvent.click(screen.getByRole("button", { name: "Grãos" }))
        expect(await screen.findByText("Nenhum item encontrado")).toBeTruthy()
        expect(screen.getByText("Mude a busca ou as categorias escolhidas.")).toBeTruthy()
    })

    it("painel do item: embalagem, − / + de 1 embalagem, piso em 0 e salvar", async () => {
        renderList()
        fireEvent.click(await screen.findByRole("button", { name: "Abrir Arroz" }))
        const panel = await screen.findByRole("dialog", { name: "Arroz" })
        expect(within(panel).getByText("Tio")).toBeTruthy()
        expect(within(panel).getByText("pacote de 5 kg")).toBeTruthy()
        const quantity = within(panel).getByLabelText("Quantidade (pacotes)") as HTMLInputElement
        const save = within(panel).getByRole("button", { name: "Salvar" }) as HTMLButtonElement
        expect(save.disabled).toBe(true)
        fireEvent.click(within(panel).getByRole("button", { name: "Aumentar (pacotes)" }))
        expect(quantity.value).toBe("3")
        for (let i = 0; i < 4; i += 1) fireEvent.click(within(panel).getByRole("button", { name: "Diminuir (pacotes)" }))
        expect(quantity.value).toBe("0")
        expect((within(panel).getByRole("button", { name: "Diminuir (pacotes)" }) as HTMLButtonElement).disabled).toBe(true)
        fireEvent.click(within(panel).getByRole("button", { name: "Aumentar (pacotes)" }))
        fireEvent.click(save)
        await waitFor(() => expect(fakeApiState.calls.find((call) => call.method === "patch")).toEqual({ method: "patch", url: "/despensa/itens/a", body: { quantidadeEmbalagens: 1 } }))
        await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
    })

    it("fechar sem salvar descarta a mudança", async () => {
        renderList()
        fireEvent.click(await screen.findByRole("button", { name: "Abrir Arroz" }))
        let panel = await screen.findByRole("dialog", { name: "Arroz" })
        fireEvent.click(within(panel).getByRole("button", { name: "Aumentar (pacotes)" }))
        fireEvent.click(within(panel).getByRole("button", { name: "Fechar" }))
        await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
        fireEvent.click(screen.getByRole("button", { name: "Abrir Arroz" }))
        panel = await screen.findByRole("dialog", { name: "Arroz" })
        expect((within(panel).getByLabelText("Quantidade (pacotes)") as HTMLInputElement).value).toBe("2")
        expect(fakeApiState.calls.some((call) => call.method === "patch")).toBe(false)
    })

    it("remover pede a confirmação atual e apaga", async () => {
        renderList()
        fireEvent.click(await screen.findByRole("button", { name: "Abrir Arroz" }))
        const panel = await screen.findByRole("dialog", { name: "Arroz" })
        fireEvent.click(within(panel).getByRole("button", { name: "Remover" }))
        const confirm = await screen.findByRole("alertdialog")
        expect(within(confirm).getByText("Remover Arroz da sua despensa?")).toBeTruthy()
        expect(within(confirm).getByText("As fotos do item também serão apagadas.")).toBeTruthy()
        fireEvent.click(within(confirm).getByRole("button", { name: "Remover" }))
        await waitFor(() => expect(fakeApiState.calls.some((call) => call.method === "delete" && call.url === "/despensa/itens/a")).toBe(true))
        await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
    })

    it("reaplicar o filtro abre de novo os grupos fechados com ele", async () => {
        renderList()
        await screen.findByText("4 itens")
        fireEvent.click(screen.getByRole("button", { name: "Grãos" }))
        await waitFor(() => expect(itemUrls()).toContain("/despensa/itens?categorias=Gr%C3%A3os"))
        fireEvent.click(await screen.findByRole("button", { name: /^Grãos ·/ }))
        await waitFor(() => expect(screen.queryByRole("button", { name: "Abrir Arroz" })).toBeNull())
        fireEvent.click(screen.getByRole("button", { name: "Todas" }))
        expect(await screen.findByRole("button", { name: "Abrir Arroz" })).toBeTruthy()
        fireEvent.click(screen.getByRole("button", { name: "Grãos" }))
        expect(await screen.findByRole("button", { name: "Abrir Arroz" })).toBeTruthy()
    })

    it("o selo Em falta acompanha a quantidade em edição", async () => {
        fakeApiState.items = [pantryItem({ id: "m", nome: "Macarrão", quantidade: 0.5, embalagem: "pacote", conteudoValor: 500, conteudoUnidade: "g" }), pantryItem({ id: "o", nome: "Óleo", quantidade: 0, embalagem: "garrafa", conteudoValor: 900, conteudoUnidade: "ml" })]
        renderList()
        fireEvent.click(await screen.findByRole("button", { name: "Abrir Macarrão" }))
        let panel = await screen.findByRole("dialog", { name: "Macarrão" })
        expect(within(panel).queryByText("Em falta")).toBeNull()
        fireEvent.click(within(panel).getByRole("button", { name: "Diminuir (pacotes)" }))
        expect(within(panel).getByText("Em falta")).toBeTruthy()
        fireEvent.click(within(panel).getByRole("button", { name: "Fechar" }))
        await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
        fireEvent.click(screen.getByRole("button", { name: "Abrir Óleo" }))
        panel = await screen.findByRole("dialog", { name: "Óleo" })
        expect(within(panel).getByText("Em falta")).toBeTruthy()
        fireEvent.click(within(panel).getByRole("button", { name: "Aumentar (garrafas)" }))
        expect(within(panel).queryByText("Em falta")).toBeNull()
    })

    it("fechar o painel devolve o foco à linha tocada (sem foco prévio); item removido foca o título da lista", async () => {
        renderList()
        const row = await screen.findByRole("button", { name: "Abrir Arroz" })
        // Toque sem foco na linha (como no Safari): o foco está em outro controle ao abrir.
        screen.getByRole("button", { name: "Abrir Vela" }).focus()
        fireEvent.click(row)
        let panel = await screen.findByRole("dialog", { name: "Arroz" })
        fireEvent.keyDown(document.activeElement ?? panel, { key: "Escape" })
        await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
        await waitFor(() => expect(document.activeElement).toBe(row))
        row.focus()
        fireEvent.click(row)
        panel = await screen.findByRole("dialog", { name: "Arroz" })
        // A lista ainda não foi relida: a linha continua na página quando o painel fecha.
        const originalGet = fakeApi.get.getMockImplementation()!
        fakeApi.get.mockImplementation(async (url: string) => {
            fakeApiState.calls.push({ method: "get", url })
            if (url.startsWith("/despensa/itens")) await new Promise(() => undefined)
            return { data: { success: true, data: url.startsWith("/despensa/categorias") ? fakeApiState.categories : null } }
        })
        try {
            fireEvent.click(within(panel).getByRole("button", { name: "Remover" }))
            fireEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Remover" }))
            await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
            expect(row.isConnected).toBe(true)
            await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("heading", { name: "Itens" })))
        } finally {
            fakeApi.get.mockImplementation(originalGet)
        }
    })

    it("grupos só animam sem movimento reduzido (abrir, fechar e a seta)", async () => {
        const { PANTRY_GROUP_CONTENT_CLASS, PANTRY_GROUP_CHEVRON_CLASS } = await import("@/features/despensa/components/PantryGroup")
        const tokens = [...PANTRY_GROUP_CONTENT_CLASS.split(" "), ...PANTRY_GROUP_CHEVRON_CLASS.split(" ")]
        const animated = tokens.filter((token) => /animate|transition|duration/.test(token))
        expect(animated.length).toBeGreaterThan(0)
        for (const token of animated) expect(token.startsWith("motion-safe:")).toBe(true)
        renderList()
        await screen.findByText("4 itens")
        const region = screen.getByRole("button", { name: "Abrir Arroz" }).closest("[data-state]") as HTMLElement
        expect(region.className).toBe(PANTRY_GROUP_CONTENT_CLASS)
    })

    it("item removido em outra aba (404): fecha o painel, relê a lista e foca o título mesmo com a linha antiga na página", async () => {
        renderList()
        const row = await screen.findByRole("button", { name: "Abrir Arroz" })
        fireEvent.click(row)
        const panel = await screen.findByRole("dialog", { name: "Arroz" })
        const before = itemUrls().length
        fakeApi.patch.mockImplementationOnce(async () => {
            throw notFound()
        })
        // A nova leitura da lista fica pendente: a linha antiga continua na página quando o painel fecha.
        const originalGet = fakeApi.get.getMockImplementation()!
        fakeApi.get.mockImplementation(async (url: string) => {
            fakeApiState.calls.push({ method: "get", url })
            if (url.startsWith("/despensa/itens")) await new Promise(() => undefined)
            return { data: { success: true, data: url.startsWith("/despensa/categorias") ? fakeApiState.categories : null } }
        })
        try {
            fireEvent.click(within(panel).getByRole("button", { name: "Aumentar (pacotes)" }))
            fireEvent.click(within(panel).getByRole("button", { name: "Salvar" }))
            await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
            await waitFor(() => expect(itemUrls().length).toBeGreaterThan(before))
            expect(row.isConnected).toBe(true)
            await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("heading", { name: "Itens" })))
        } finally {
            fakeApi.get.mockImplementation(originalGet)
        }
        expect(feedback.shake).not.toHaveBeenCalled()
    })

    it("buscar mantém o resultado anterior esmaecido até o novo chegar (sem voltar ao skeleton)", async () => {
        renderList()
        await screen.findByRole("button", { name: "Abrir Arroz" })
        let release: () => void = () => undefined
        const originalGet = fakeApi.get.getMockImplementation()!
        fakeApi.get.mockImplementation(async (url: string) => {
            if (url.startsWith("/despensa/itens?")) {
                fakeApiState.calls.push({ method: "get", url })
                await new Promise<void>((resolve) => (release = resolve))
                return { data: { success: true, data: ITEMS.filter((item) => item.nome === "Leite") } }
            }
            return originalGet(url)
        })
        try {
            fireEvent.change(screen.getByLabelText("Buscar na despensa"), { target: { value: "lei" } })
            await waitFor(() => expect(itemUrls().some((url) => url.includes("busca=lei"))).toBe(true))
            const results = screen.getByTestId("pantry-results")
            expect(results.getAttribute("aria-busy")).toBe("true")
            expect(results.className).toContain("opacity-60")
            expect(screen.getByRole("button", { name: "Abrir Arroz" })).toBeTruthy()
            expect(screen.queryByLabelText("Carregando a despensa")).toBeNull()
            release()
            await waitFor(() => expect(screen.queryByRole("button", { name: "Abrir Arroz" })).toBeNull())
            expect(screen.getByRole("button", { name: "Abrir Leite" })).toBeTruthy()
            expect(screen.getByTestId("pantry-results").hasAttribute("aria-busy")).toBe(false)
        } finally {
            fakeApi.get.mockImplementation(originalGet)
        }
    })

    it("item removido sai da lista quando ela é relida", async () => {
        renderList()
        fireEvent.click(await screen.findByRole("button", { name: "Abrir Arroz" }))
        const panel = await screen.findByRole("dialog", { name: "Arroz" })
        fakeApiState.items = ITEMS.filter((item) => item.id !== "a")
        fireEvent.click(within(panel).getByRole("button", { name: "Remover" }))
        fireEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Remover" }))
        await waitFor(() => expect(screen.queryByRole("button", { name: "Abrir Arroz" })).toBeNull())
        expect(screen.getByRole("button", { name: "Abrir Leite" })).toBeTruthy()
        expect(feedback.shake).not.toHaveBeenCalled()
    })

    it("ajustar falha (500): o painel continua aberto e as ações tremem", async () => {
        renderList()
        fireEvent.click(await screen.findByRole("button", { name: "Abrir Arroz" }))
        const panel = await screen.findByRole("dialog", { name: "Arroz" })
        fakeApi.patch.mockImplementationOnce(async () => {
            throw serverError()
        })
        fireEvent.click(within(panel).getByRole("button", { name: "Aumentar (pacotes)" }))
        fireEvent.click(within(panel).getByRole("button", { name: "Salvar" }))
        await waitFor(() => expect(feedback.shake).toHaveBeenCalledTimes(1))
        expect(screen.getByRole("dialog", { name: "Arroz" })).toBeTruthy()
        expect((within(panel).getByLabelText("Quantidade (pacotes)") as HTMLInputElement).value).toBe("3")
    })

    it("remover falha (500): a confirmação fecha, o painel fica e as ações tremem", async () => {
        renderList()
        fireEvent.click(await screen.findByRole("button", { name: "Abrir Arroz" }))
        const panel = await screen.findByRole("dialog", { name: "Arroz" })
        fakeApi.delete.mockImplementationOnce(async () => {
            throw serverError()
        })
        fireEvent.click(within(panel).getByRole("button", { name: "Remover" }))
        fireEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Remover" }))
        await waitFor(() => expect(feedback.shake).toHaveBeenCalledTimes(1))
        await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull())
        expect(screen.getByRole("dialog", { name: "Arroz" })).toBeTruthy()
    })
})
