/**
 * @vitest-environment happy-dom
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { cleanup, renderHook, waitFor } from "@testing-library/react"
import { QueryClient } from "@tanstack/react-query"
import { fakeApi, fakeApiState, pantryItem, resetFakeApi, submissionDto, withQuery } from "../helpers/despensa-api"

const toast = { success: vi.fn(), error: vi.fn(), warning: vi.fn() }
vi.mock("sonner", () => ({ toast, Toaster: () => null }))
vi.mock("@/lib/api", async (original) => ({ ...(await original<typeof import("@/lib/api")>()), api: fakeApi }))
vi.mock("@/lib/pusher/client", () => ({ isPusherClientAvailable: () => false, acquireChannel: vi.fn(), releaseChannel: vi.fn() }))

const { announceSavedProduct, pantryKeys, usePantrySubmission } = await import("@/features/despensa/hooks/usePantry")

/** "Adicionar produto" gravado direto: o aviso com o nome e a embalagem, e o aviso das fotos que passaram do teto. */
describe("produto gravado direto", () => {
    beforeEach(() => {
        resetFakeApi()
        vi.clearAllMocks()
    })
    afterEach(cleanup)

    it("avisa '<nome>: +1 <embalagem> na despensa' com o item relido e as fotos descartadas", async () => {
        const arroz = pantryItem({ nome: "Arroz Tio João", embalagem: "pacote" })
        fakeApiState.items = [arroz]
        const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
        // O produto já estava na lista (gravar direto só acontece com produto cadastrado).
        client.setQueryData(pantryKeys.items({ busca: "", categorias: [] }), [arroz])
        await announceSavedProduct(client, { id: "s1", status: "gravado", itemId: arroz.id, embalagens: 1, fotosDescartadas: 2 })
        expect(toast.success).toHaveBeenCalledWith("Arroz Tio João: +1 pacote na despensa")
        expect(toast.warning).toHaveBeenCalledWith("Arroz Tio João já tem 12 fotos; as novas não foram guardadas.")
    })

    it("sem Pusher, a leitura do produto que some sem salvar nem cancelar vira 'Envio concluído na despensa.'", async () => {
        fakeApiState.submission = submissionDto({ status: "processando", modo: "produto" })
        const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
        const { result } = renderHook(() => usePantrySubmission("u1"), { wrapper: ({ children }) => withQuery(children, client) })
        await waitFor(() => expect(result.current.data?.status).toBe("processando"))
        fakeApiState.submission = null
        await result.current.refetch()
        await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Envio concluído na despensa."))
        expect(toast.success).toHaveBeenCalledTimes(1)
    })

    it("sem Pusher, a confirmação consultável traz o produto e as fotos que não foram guardadas", async () => {
        const arroz = pantryItem({ id: "arroz", nome: "Arroz Tio João", embalagem: "pacote" })
        fakeApiState.items = [arroz]
        fakeApiState.submission = submissionDto({ id: "s3", status: "processando", modo: "produto" })
        fakeApiState.saveReceipt = { id: "s3", status: "gravado", itemId: "arroz", embalagens: 1, fotosDescartadas: 1 }
        const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
        client.setQueryData(pantryKeys.items({ busca: "", categorias: [] }), [arroz])
        const { result } = renderHook(() => usePantrySubmission("u1"), { wrapper: ({ children }) => withQuery(children, client) })
        await waitFor(() => expect(result.current.data?.status).toBe("processando"))
        fakeApiState.submission = null
        await result.current.refetch()
        await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Arroz Tio João: +1 pacote na despensa"))
        expect(toast.warning).toHaveBeenCalledWith("Arroz Tio João já tem 12 fotos; as novas não foram guardadas.")
        expect(fakeApiState.calls).toContainEqual({ method: "get", url: "/despensa/envio/gravado", body: { id: "s3" } })
    })

    it("sem o produto na lista, o aviso das fotos de fora sai genérico", async () => {
        const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
        await announceSavedProduct(client, { id: "s4", status: "gravado", itemId: "sumiu", embalagens: 1, fotosDescartadas: 2 })
        expect(toast.success).toHaveBeenCalledWith("Envio concluído na despensa.")
        expect(toast.warning).toHaveBeenCalledWith("2 fotos não foram guardadas: o produto já tem 12 fotos.")
    })

    it("o texto lido que some (salvo em outra aba) não avisa gravado", async () => {
        fakeApiState.submission = submissionDto({ id: "s2", status: "processando", modo: "texto" })
        const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
        const { result } = renderHook(() => usePantrySubmission("u1"), { wrapper: ({ children }) => withQuery(children, client) })
        await waitFor(() => expect(result.current.data?.status).toBe("processando"))
        fakeApiState.submission = null
        await result.current.refetch()
        expect(toast.success).not.toHaveBeenCalled()
    })
})
