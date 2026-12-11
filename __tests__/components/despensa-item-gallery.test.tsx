/**
 * @vitest-environment happy-dom
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { framerMotionMock } from "../helpers/framer-motion"
import { fakeApi, fakeApiState, pantryItem, resetFakeApi, withQuery } from "../helpers/despensa-api"

vi.mock("framer-motion", () => framerMotionMock())
vi.mock("@/components/motion/useShake", () => ({ useShake: () => [{ current: null }, vi.fn()], usePulse: () => [{ current: null }, () => undefined] }))
vi.mock("@/lib/api", async (original) => ({ ...(await original<typeof import("@/lib/api")>()), api: fakeApi }))
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), warning: vi.fn() }))
vi.mock("sonner", () => ({ toast, Toaster: () => null }))

const { PantryList } = await import("@/features/despensa/components/PantryList")

/**
 * Galeria da ficha do produto (FOM-10): todas as fotos, a capa com o selo e "Usar como capa" nas outras; a capa marcada
 * é a que aparece na lista e no topo do painel.
 */

const gallery = () => screen.getByTestId("pantry-item-gallery")
const coverSrc = () => screen.getByTestId("pantry-item-photo").querySelector("img")?.getAttribute("src") ?? null

async function openItem(nome = "Arroz") {
    render(withQuery(<PantryList />))
    fireEvent.click(await screen.findByRole("button", { name: `Abrir ${nome}` }))
    await screen.findByTestId("pantry-item-photo")
}

describe("Galeria do produto", () => {
    beforeEach(() => {
        resetFakeApi()
        vi.clearAllMocks()
    })
    afterEach(cleanup)

    it("mostra todas as fotos, o selo Capa na capa marcada (que é a da lista) e Usar como capa nas outras", async () => {
        fakeApiState.items = [pantryItem({ id: "a", nome: "Arroz", fotos: [{ id: "f1", capa: false }, { id: "f2", capa: true }, { id: "f3", capa: false }] })]
        render(withQuery(<PantryList />))
        const row = await screen.findByRole("button", { name: "Abrir Arroz" })
        expect(row.querySelector("img")?.getAttribute("src")).toContain("/api/despensa/itens/a/fotos/f2")
        fireEvent.click(row)
        await screen.findByTestId("pantry-item-photo")
        expect(coverSrc()).toContain("/fotos/f2")
        const items = within(gallery()).getAllByRole("listitem")
        expect(items).toHaveLength(3)
        expect(items.map((item) => item.getAttribute("data-cover"))).toEqual([null, "true", null])
        expect(within(items[1]!).getByText("Capa")).toBeTruthy()
        expect(within(gallery()).getAllByRole("button", { name: /como capa/ })).toHaveLength(2)
        for (const button of within(gallery()).getAllByRole("button", { name: /como capa/ })) expect(button.className).toContain("min-h-11")
    })

    it("Usar como capa grava a capa e o painel e a lista mostram a nova na hora", async () => {
        fakeApiState.items = [pantryItem({ id: "a", nome: "Arroz", fotos: ["f1", "f2"] })]
        await openItem()
        expect(coverSrc()).toContain("/fotos/f1")
        fireEvent.click(within(gallery()).getByRole("button", { name: "Usar Foto 2 de Arroz como capa" }))
        await waitFor(() => expect(coverSrc()).toContain("/fotos/f2"))
        expect(fakeApiState.calls).toContainEqual({ method: "put", url: "/despensa/itens/a/capa", body: { fotoId: "f2" } })
        expect(toast.success).toHaveBeenCalledWith("Capa atualizada")
        expect(within(gallery()).getAllByRole("listitem").map((item) => item.getAttribute("data-cover"))).toEqual([null, "true"])
    })

    it("com uma foto só, sem galeria (a capa já está no topo)", async () => {
        fakeApiState.items = [pantryItem({ id: "a", nome: "Arroz", fotos: ["f1"] })]
        await openItem()
        expect(screen.queryByTestId("pantry-item-gallery")).toBeNull()
    })

    it("validade e o nome na nota mais recente aparecem na ficha", async () => {
        fakeApiState.items = [pantryItem({ id: "a", nome: "Leite integral", validade: "2027-03-31", nomesNota: ["LEITE INT ITALAC", "LEITE INT PIRACANJUBA 1L"] })]
        await openItem("Leite integral")
        expect(screen.getByText("31/03/2027")).toBeTruthy()
        expect(screen.getByText("LEITE INT PIRACANJUBA 1L")).toBeTruthy()
        expect(screen.queryByText("LEITE INT ITALAC")).toBeNull()
    })
})
