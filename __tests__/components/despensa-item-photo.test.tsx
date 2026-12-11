/**
 * @vitest-environment happy-dom
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { framerMotionMock } from "../helpers/framer-motion"
import { fakeApi, fakeApiState, pantryItem, resetFakeApi, withQuery } from "../helpers/despensa-api"

vi.mock("framer-motion", () => framerMotionMock())
vi.mock("@/components/motion/useShake", () => ({ useShake: () => [{ current: null }, vi.fn()], usePulse: () => [{ current: null }, () => undefined] }))
vi.mock("@/lib/api", async (original) => ({ ...(await original<typeof import("@/lib/api")>()), api: fakeApi }))
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }))
vi.mock("sonner", () => ({ toast, Toaster: () => null }))

const { PantryList } = await import("@/features/despensa/components/PantryList")

/**
 * Foto do item pelo painel (FOM-11): a capa (ou o ícone sem foto) abre Galeria e Câmera; a foto escolhida vira a capa
 * na hora; cancelar não faz nada; falha mantém a capa e oferece tentar de novo; com foto, "Remover foto" confirma.
 */

const axiosError = (status: number, error: string, code?: string) => Object.assign(new Error(String(status)), { isAxiosError: true, response: { status, data: { success: false, error, ...(code ? { code } : {}) } } })
const jpg = (name = "foto.jpg") => new File([new Uint8Array(8)], name, { type: "image/jpeg" })
const photoButton = () => screen.getByTestId("pantry-item-photo") as HTMLButtonElement
const coverSrc = () => photoButton().querySelector("img")?.getAttribute("src") ?? null
const gallery = () => screen.getByTestId("photo-picker-gallery") as HTMLInputElement
const photoPosts = () => fakeApi.post.mock.calls.filter(([url]) => String(url).endsWith("/fotos"))

async function openItem(nome = "Arroz") {
    render(withQuery(<PantryList />))
    fireEvent.click(await screen.findByRole("button", { name: `Abrir ${nome}` }))
    await screen.findByTestId("pantry-item-photo")
}
const openMenu = async () => {
    fireEvent.pointerDown(photoButton(), { button: 0, ctrlKey: false, pointerType: "mouse" })
    await screen.findByRole("menuitem", { name: "Galeria" })
}
const pick = (files: File[]) => fireEvent.change(gallery(), { target: { files } })

describe("Foto do item no painel", () => {
    beforeEach(() => {
        resetFakeApi()
        fakeApi.post.mockClear()
        fakeApi.delete.mockClear()
        toast.success.mockReset()
        toast.error.mockReset()
    })
    afterEach(cleanup)

    it("produto com foto: tocar na capa abre Galeria, Câmera e Remover foto", async () => {
        fakeApiState.items = [pantryItem({ id: "a", nome: "Arroz", fotos: ["capa"] })]
        await openItem()
        expect(photoButton().getAttribute("aria-label")).toBe("Trocar foto do produto")
        expect(coverSrc()).toContain("/api/despensa/itens/a/fotos/capa")
        await openMenu()
        expect(screen.getByRole("menuitem", { name: "Câmera" })).toBeTruthy()
        expect(screen.getByRole("menuitem", { name: "Remover foto" })).toBeTruthy()
        expect(gallery().multiple).toBe(false)
    })

    it("produto sem foto: o ícone abre o menu sem Remover e a foto escolhida vira a capa na hora", async () => {
        fakeApiState.items = [pantryItem({ id: "a", nome: "Arroz", fotos: [] })]
        await openItem()
        expect(photoButton().getAttribute("aria-label")).toBe("Adicionar foto do produto")
        expect(photoButton().querySelector("[data-testid=pantry-thumbnail-icon]")).toBeTruthy()
        await openMenu()
        expect(screen.queryByRole("menuitem", { name: "Remover foto" })).toBeNull()
        fireEvent.click(screen.getByRole("menuitem", { name: "Galeria" }))
        const file = jpg()
        pick([file])
        await waitFor(() => expect(coverSrc()).toMatch(/\/api\/despensa\/itens\/a\/fotos\/nova-/))
        expect(photoButton().querySelector("[data-testid=pantry-thumbnail-icon]")).toBeNull()
        expect(photoButton().getAttribute("aria-label")).toBe("Trocar foto do produto")
        const [[url, form]] = photoPosts() as unknown as [[string, FormData]]
        expect(url).toBe("/despensa/itens/a/fotos")
        expect(form.get("foto")).toBe(file)
        expect(toast.success).toHaveBeenCalledWith("Foto atualizada")
    })

    it("cancelar a Galeria não envia, não avisa e mantém a capa", async () => {
        fakeApiState.items = [pantryItem({ id: "a", nome: "Arroz", fotos: ["capa"] })]
        await openItem()
        pick([])
        await act(async () => undefined)
        expect(photoPosts()).toHaveLength(0)
        expect(toast.error).not.toHaveBeenCalled()
        expect(coverSrc()).toContain("/fotos/capa")
    })

    it("falha no envio mantém a capa, avisa e Tentar de novo reenvia o mesmo arquivo", async () => {
        fakeApiState.items = [pantryItem({ id: "a", nome: "Arroz", fotos: ["capa"] })]
        fakeApiState.itemPhotoError = axiosError(500, "Falha no servidor")
        await openItem()
        const file = jpg()
        pick([file])
        await waitFor(() => expect(toast.error).toHaveBeenCalledTimes(1))
        const [message, options] = toast.error.mock.calls[0] as [string, { action: { label: string; onClick: () => void } }]
        expect(message).toBe("Falha no servidor")
        expect(options.action.label).toBe("Tentar de novo")
        expect(coverSrc()).toContain("/fotos/capa")
        expect(photoButton().disabled).toBe(false)
        fakeApiState.itemPhotoError = null
        act(() => options.action.onClick())
        await waitFor(() => expect(coverSrc()).toMatch(/\/fotos\/nova-/))
        const sent = photoPosts() as unknown as [string, FormData][]
        expect(sent).toHaveLength(2)
        expect(sent[1]![1].get("foto")).toBe(file)
    })

    it("enquanto envia: capa atual com o indicador, botão desativado e um segundo arquivo ignorado", async () => {
        fakeApiState.items = [pantryItem({ id: "a", nome: "Arroz", fotos: ["capa"] })]
        let release = () => undefined as void
        fakeApiState.uploadGate = new Promise<void>((resolve) => (release = resolve))
        await openItem()
        pick([jpg("1.jpg")])
        pick([jpg("2.jpg")])
        await waitFor(() => expect(photoButton().disabled).toBe(true))
        expect(photoButton().getAttribute("aria-busy")).toBe("true")
        expect(screen.getByRole("status", { name: "Enviando" })).toBeTruthy()
        expect(coverSrc()).toContain("/fotos/capa")
        expect(photoPosts()).toHaveLength(1)
        await act(async () => release())
        await waitFor(() => expect(photoButton().disabled).toBe(false))
        expect(screen.queryByRole("status", { name: "Enviando" })).toBeNull()
    })

    it("Remover foto pede confirmação e a próxima foto vira a capa", async () => {
        fakeApiState.items = [pantryItem({ id: "a", nome: "Arroz", fotos: ["capa", "outra"] })]
        await openItem()
        await openMenu()
        fireEvent.click(screen.getByRole("menuitem", { name: "Remover foto" }))
        expect(await screen.findByText("Remover esta foto de Arroz?")).toBeTruthy()
        expect(fakeApi.delete).not.toHaveBeenCalled()
        fireEvent.click(screen.getByRole("button", { name: "Remover" }))
        await waitFor(() => expect(coverSrc()).toContain("/fotos/outra"))
        expect(fakeApi.delete).toHaveBeenCalledWith("/despensa/itens/a/fotos/capa")
        expect(toast.success).toHaveBeenCalledWith("Foto removida")
    })

    it("remover a única foto volta ao ícone de embalagem", async () => {
        fakeApiState.items = [pantryItem({ id: "a", nome: "Arroz", fotos: ["capa"] })]
        await openItem()
        await openMenu()
        fireEvent.click(screen.getByRole("menuitem", { name: "Remover foto" }))
        fireEvent.click(await screen.findByRole("button", { name: "Remover" }))
        await waitFor(() => expect(photoButton().querySelector("[data-testid=pantry-thumbnail-icon]")).toBeTruthy())
        expect(photoButton().getAttribute("aria-label")).toBe("Adicionar foto do produto")
    })

    it("item removido em outra aba (404): o envio fecha o painel", async () => {
        fakeApiState.items = [pantryItem({ id: "a", nome: "Arroz", fotos: [] })]
        fakeApiState.itemPhotoError = axiosError(404, "Item não encontrado", "NOT_FOUND")
        await openItem()
        pick([jpg()])
        await waitFor(() => expect(screen.queryByTestId("pantry-item-photo")).toBeNull())
        expect(toast.error).toHaveBeenCalledWith("Item não encontrado")
    })

    it("foto que já sumiu (404 PHOTO_NOT_FOUND) avisa sem fechar o painel", async () => {
        fakeApiState.items = [pantryItem({ id: "a", nome: "Arroz", fotos: ["capa"] })]
        fakeApiState.itemPhotoError = axiosError(404, "Foto não encontrada", "PHOTO_NOT_FOUND")
        await openItem()
        await openMenu()
        fireEvent.click(screen.getByRole("menuitem", { name: "Remover foto" }))
        fireEvent.click(await screen.findByRole("button", { name: "Remover" }))
        await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Foto não encontrada"))
        expect(screen.getByTestId("pantry-item-photo")).toBeTruthy()
    })
})
