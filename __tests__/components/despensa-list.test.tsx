/**
 * @vitest-environment happy-dom
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { framerMotionMock } from "../helpers/framer-motion"
import { fakeApi, fakeApiState, pantryItem, resetFakeApi, withQuery } from "../helpers/despensa-api"

vi.mock("framer-motion", () => framerMotionMock())
vi.mock("@/lib/api", async (original) => ({ ...(await original<typeof import("@/lib/api")>()), api: fakeApi }))

const { PantryList, PANTRY_STICKY_CLASS } = await import("@/features/despensa/components/PantryList")

const ITEMS = [
    pantryItem({ id: "a", nome: "Arroz", quantidade: 2, unidade: "kg", categorias: ["Grãos"], marca: "Tio" }),
    pantryItem({ id: "f", nome: "Feijão", quantidade: 0, unidade: "kg", categorias: ["graos"] }),
    pantryItem({ id: "l", nome: "Leite", quantidade: 1, unidade: "l", categorias: ["Laticínios", "Grãos"] }),
    pantryItem({ id: "v", nome: "Vela", quantidade: 3, unidade: "unidade", categorias: [] }),
]
const renderList = () => render(withQuery(<PantryList />))
const groupTrigger = (name: RegExp) => screen.getByRole("button", { name })
const itemUrls = () => fakeApiState.calls.filter((call) => call.method === "get" && call.url.startsWith("/despensa/itens")).map((call) => call.url)
const notFound = () => Object.assign(new Error("404"), { isAxiosError: true, response: { status: 404, data: { success: false, error: "Item não encontrado" } } })

describe("Lista da despensa", () => {
    beforeEach(() => {
        resetFakeApi()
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

    it("painel do item: detalhes, − / + com o passo da unidade, piso em 0 e salvar", async () => {
        renderList()
        fireEvent.click(await screen.findByRole("button", { name: "Abrir Arroz" }))
        const panel = await screen.findByRole("dialog", { name: "Arroz" })
        expect(within(panel).getByText("Tio")).toBeTruthy()
        const quantity = within(panel).getByLabelText("Quantidade (kg)") as HTMLInputElement
        const save = within(panel).getByRole("button", { name: "Salvar" }) as HTMLButtonElement
        expect(save.disabled).toBe(true)
        fireEvent.click(within(panel).getByRole("button", { name: "Aumentar (kg)" }))
        expect(quantity.value).toBe("2,5")
        for (let i = 0; i < 6; i += 1) fireEvent.click(within(panel).getByRole("button", { name: "Diminuir (kg)" }))
        expect(quantity.value).toBe("0")
        expect((within(panel).getByRole("button", { name: "Diminuir (kg)" }) as HTMLButtonElement).disabled).toBe(true)
        fireEvent.click(within(panel).getByRole("button", { name: "Aumentar (kg)" }))
        fireEvent.click(save)
        await waitFor(() => expect(fakeApiState.calls.find((call) => call.method === "patch")).toEqual({ method: "patch", url: "/despensa/itens/a", body: { quantidade: 0.5 } }))
        await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
    })

    it("fechar sem salvar descarta a mudança", async () => {
        renderList()
        fireEvent.click(await screen.findByRole("button", { name: "Abrir Arroz" }))
        let panel = await screen.findByRole("dialog", { name: "Arroz" })
        fireEvent.click(within(panel).getByRole("button", { name: "Aumentar (kg)" }))
        fireEvent.click(within(panel).getByRole("button", { name: "Fechar" }))
        await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
        fireEvent.click(screen.getByRole("button", { name: "Abrir Arroz" }))
        panel = await screen.findByRole("dialog", { name: "Arroz" })
        expect((within(panel).getByLabelText("Quantidade (kg)") as HTMLInputElement).value).toBe("2")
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

    it("item removido em outra aba (404): fecha o painel e relê a lista", async () => {
        renderList()
        fireEvent.click(await screen.findByRole("button", { name: "Abrir Arroz" }))
        const panel = await screen.findByRole("dialog", { name: "Arroz" })
        const before = itemUrls().length
        fakeApi.patch.mockImplementationOnce(async () => {
            throw notFound()
        })
        fireEvent.click(within(panel).getByRole("button", { name: "Aumentar (kg)" }))
        fireEvent.click(within(panel).getByRole("button", { name: "Salvar" }))
        await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
        await waitFor(() => expect(itemUrls().length).toBeGreaterThan(before))
    })
})
