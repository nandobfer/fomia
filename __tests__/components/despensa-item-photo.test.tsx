/**
 * @vitest-environment happy-dom
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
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

    it("falha no envio mantém a capa e o painel mostra o aviso com Tentar de novo, alcançável pelo teclado, que reenvia o mesmo arquivo", async () => {
        fakeApiState.items = [pantryItem({ id: "a", nome: "Arroz", fotos: ["capa"] })]
        fakeApiState.itemPhotoError = axiosError(500, "Falha no servidor")
        await openItem()
        const file = jpg()
        pick([file])
        const alert = await screen.findByRole("alert")
        expect(alert.textContent).toContain("Falha no servidor")
        expect(toast.error).toHaveBeenCalledWith("Falha no servidor")
        expect(coverSrc()).toContain("/fotos/capa")
        expect(photoButton().disabled).toBe(false)
        // O botão fica dentro do painel modal (o foco preso no diálogo o alcança), não no toast global.
        const retry = screen.getByRole("button", { name: "Tentar de novo" })
        expect(screen.getByRole("dialog").contains(retry)).toBe(true)
        retry.focus()
        expect(document.activeElement).toBe(retry)
        fakeApiState.itemPhotoError = null
        fireEvent.click(retry)
        await waitFor(() => expect(coverSrc()).toMatch(/\/fotos\/nova-/))
        expect(screen.queryByRole("alert")).toBeNull()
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

    it("HEIC da galeria é recusado antes do envio (a capa viraria o ícone) e a capa atual fica", async () => {
        fakeApiState.items = [pantryItem({ id: "a", nome: "Arroz", fotos: ["capa"] })]
        await openItem()
        expect(gallery().accept).toBe("image/jpeg,image/png,image/webp")
        pick([new File([new Uint8Array(8)], "IMG_1.HEIC", { type: "image/heic" })])
        await act(async () => undefined)
        expect(photoPosts()).toHaveLength(0)
        expect(toast.error).toHaveBeenCalledWith("IMG_1.HEIC: Formato não aceito para a foto do produto. Use JPG, PNG ou WEBP.")
        expect(coverSrc()).toContain("/fotos/capa")
    })

    it("fechar e reabrir o item no meio do envio: o painel reaberto mostra o envio e recebe a capa nova", async () => {
        fakeApiState.items = [pantryItem({ id: "a", nome: "Arroz", fotos: ["capa"] })]
        let release = () => undefined as void
        fakeApiState.uploadGate = new Promise<void>((resolve) => (release = resolve))
        await openItem()
        pick([jpg()])
        await waitFor(() => expect(photoButton().disabled).toBe(true))
        fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Fechar" }))
        await waitFor(() => expect(screen.queryByTestId("pantry-item-photo")).toBeNull())
        fireEvent.click(screen.getByRole("button", { name: "Abrir Arroz" }))
        await screen.findByTestId("pantry-item-photo")
        expect(photoButton().disabled).toBe(true)
        expect(screen.getByRole("status", { name: "Enviando" })).toBeTruthy()
        expect(coverSrc()).toContain("/fotos/capa")
        // Um arquivo escolhido no painel reaberto não dispara um segundo envio.
        pick([jpg("2.jpg")])
        await act(async () => release())
        await waitFor(() => expect(coverSrc()).toMatch(/\/fotos\/nova-/))
        expect(photoButton().disabled).toBe(false)
        expect(photoPosts()).toHaveLength(1)
    })

    it("reabrir o item depois da resposta do envio, com a releitura da lista ainda pendente, já mostra a capa nova", async () => {
        fakeApiState.items = [pantryItem({ id: "a", nome: "Arroz", fotos: ["capa"] })]
        await openItem()
        let releaseList = () => undefined as void
        fakeApiState.listGate = new Promise<void>((resolve) => (releaseList = resolve))
        pick([jpg()])
        await waitFor(() => expect(coverSrc()).toMatch(/\/fotos\/nova-/))
        fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Fechar" }))
        await waitFor(() => expect(screen.queryByTestId("pantry-item-photo")).toBeNull())
        fireEvent.click(screen.getByRole("button", { name: "Abrir Arroz" }))
        await screen.findByTestId("pantry-item-photo")
        expect(coverSrc()).toMatch(/\/fotos\/nova-/)
        await act(async () => releaseList())
        expect(coverSrc()).toMatch(/\/fotos\/nova-/)
    })

    it("reabrir pela linha provisória de um filtro ainda carregando, depois da resposta do envio, mostra a capa nova", async () => {
        fakeApiState.items = [pantryItem({ id: "a", nome: "Arroz", fotos: ["capa"], categorias: ["Grãos"] })]
        fakeApiState.categories = ["Grãos"]
        let releasePost = () => undefined as void
        fakeApiState.uploadGate = new Promise<void>((resolve) => (releasePost = resolve))
        await openItem()
        pick([jpg()])
        await waitFor(() => expect(photoButton().disabled).toBe(true))
        fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Fechar" }))
        await waitFor(() => expect(screen.queryByTestId("pantry-item-photo")).toBeNull())
        // Filtro novo: o primeiro GET dele fica pendente e a lista mostra o resultado anterior (provisório).
        let releaseList = () => undefined as void
        fakeApiState.listGate = new Promise<void>((resolve) => (releaseList = resolve))
        fireEvent.click(screen.getByRole("button", { name: "Grãos" }))
        await act(async () => releasePost())
        await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Foto atualizada"))
        fireEvent.click(screen.getByRole("button", { name: "Abrir Arroz" }))
        await screen.findByTestId("pantry-item-photo")
        expect(coverSrc()).toMatch(/\/fotos\/nova-/)
        await act(async () => releaseList())
        expect(coverSrc()).toMatch(/\/fotos\/nova-/)
    })

    it("resposta atrasada da foto não desfaz na lista um ajuste de quantidade mais novo, mesmo com o mesmo updatedAt (decide a versão)", async () => {
        const T0 = "2026-12-11T12:00:00.000Z"
        fakeApiState.items = [pantryItem({ id: "a", nome: "Arroz", quantidade: 2, fotos: ["capa"], updatedAt: T0 })]
        await openItem()
        let releasePost = () => undefined as void
        const gate = new Promise<void>((resolve) => (releasePost = resolve))
        // O servidor gravou a capa com 2 embalagens (T1), mas a resposta só chega depois do ajuste para 3 (T2).
        fakeApi.post.mockImplementationOnce(async (url: string) => {
            fakeApiState.calls.push({ method: "post", url })
            await gate
            return { data: { success: true, data: pantryItem({ id: "a", nome: "Arroz", quantidade: 2, fotos: ["nova-1", "capa"], versao: 1, updatedAt: "2026-12-11T12:00:01.000Z" }) } }
        })
        pick([jpg()])
        await waitFor(() => expect(photoButton().disabled).toBe(true))
        fakeApiState.items = [pantryItem({ id: "a", nome: "Arroz", quantidade: 3, fotos: ["nova-1", "capa"], versao: 2, updatedAt: "2026-12-11T12:00:01.000Z" })]
        const panel = screen.getByRole("dialog")
        fireEvent.click(within(panel).getByRole("button", { name: "Aumentar (pacotes)" }))
        fireEvent.click(within(panel).getByRole("button", { name: "Salvar" }))
        await waitFor(() => expect(screen.queryByTestId("pantry-item-photo")).toBeNull())
        await screen.findByText("3 pacotes de 5 kg")
        // A próxima releitura fica pendente: só o cache decide o que o painel reaberto copia.
        fakeApiState.listGate = new Promise<void>(() => undefined)
        await act(async () => releasePost())
        await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Foto atualizada"))
        expect(screen.getByText("3 pacotes de 5 kg")).toBeTruthy()
        fireEvent.click(screen.getByRole("button", { name: "Abrir Arroz" }))
        await screen.findByTestId("pantry-item-photo")
        expect((within(screen.getByRole("dialog")).getByLabelText("Quantidade (pacotes)") as HTMLInputElement).value).toBe("3")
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
