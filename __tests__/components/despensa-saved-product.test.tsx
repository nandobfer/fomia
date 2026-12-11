/**
 * @vitest-environment happy-dom
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { act, cleanup, renderHook, waitFor } from "@testing-library/react"
import { QueryClient } from "@tanstack/react-query"
import { fakeApi, fakeApiState, pantryItem, resetFakeApi, submissionDto, withQuery } from "../helpers/despensa-api"

const toast = { success: vi.fn(), error: vi.fn(), warning: vi.fn() }
vi.mock("sonner", () => ({ toast, Toaster: () => null }))
vi.mock("@/lib/api", async (original) => ({ ...(await original<typeof import("@/lib/api")>()), api: fakeApi }))
vi.mock("@/lib/pusher/client", () => ({ isPusherClientAvailable: () => false, acquireChannel: vi.fn(), releaseChannel: vi.fn() }))

const { SAVE_RECEIPT_TIMEOUT_MS, announceSavedProduct, pantryKeys, useAddPantryPhoto, usePantrySubmission } = await import("@/features/despensa/hooks/usePantry")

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

    it("sem Pusher, a leitura do produto que some com a confirmação (produto fora da lista) vira 'Envio concluído na despensa.'", async () => {
        fakeApiState.submission = submissionDto({ status: "processando", modo: "produto" })
        fakeApiState.saveReceipt = { id: "s1", status: "gravado", itemId: "fora-da-lista", embalagens: 1, fotosDescartadas: 0 }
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

    it("outra aba abre um rascunho antes da próxima consulta: a confirmação do envio gravado ainda é lida e avisa", async () => {
        const arroz = pantryItem({ id: "arroz", nome: "Arroz Tio João", embalagem: "pacote" })
        fakeApiState.items = [arroz]
        fakeApiState.submission = submissionDto({ id: "s5", status: "processando", modo: "produto" })
        fakeApiState.saveReceipt = { id: "s5", status: "gravado", itemId: "arroz", embalagens: 1, fotosDescartadas: 1 }
        const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
        client.setQueryData(pantryKeys.items({ busca: "", categorias: [] }), [arroz])
        const { result } = renderHook(() => usePantrySubmission("u1"), { wrapper: ({ children }) => withQuery(children, client) })
        await waitFor(() => expect(result.current.data?.status).toBe("processando"))
        fakeApiState.submission = submissionDto({ id: "s6", status: "rascunho", revisao: 0 })
        await result.current.refetch()
        await waitFor(() => expect(toast.warning).toHaveBeenCalledWith("Arroz Tio João já tem 12 fotos; as novas não foram guardadas."))
        expect(fakeApiState.calls).toContainEqual({ method: "get", url: "/despensa/envio/gravado", body: { id: "s5" } })
    })

    it("a consulta da confirmação falha (503) com outro rascunho aberto: tenta de novo e avisa quando responde", async () => {
        const arroz = pantryItem({ id: "arroz", nome: "Arroz Tio João", embalagem: "pacote" })
        fakeApiState.items = [arroz]
        fakeApiState.submission = submissionDto({ id: "s8", status: "processando", modo: "produto" })
        fakeApiState.saveReceipt = { id: "s8", status: "gravado", itemId: "arroz", embalagens: 1, fotosDescartadas: 1 }
        fakeApiState.saveReceiptFailures = 1
        const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
        client.setQueryData(pantryKeys.items({ busca: "", categorias: [] }), [arroz])
        const { result } = renderHook(() => usePantrySubmission("u1"), { wrapper: ({ children }) => withQuery(children, client) })
        await waitFor(() => expect(result.current.data?.status).toBe("processando"))
        fakeApiState.submission = submissionDto({ id: "s9", status: "rascunho", revisao: 0 })
        await result.current.refetch()
        expect(fakeApiState.calls.filter((call) => call.url === "/despensa/envio/gravado")).toHaveLength(1)
        expect(toast.warning).not.toHaveBeenCalled()
        // Com a confirmação pendente, a consulta periódica continua (o rascunho novo, sozinho, não a manteria).
        const query = client.getQueryCache().find({ queryKey: pantryKeys.submission })!
        const interval = query.observers[0]!.options.refetchInterval as (q: typeof query) => number | false
        expect(interval(query)).toBeGreaterThan(0)
        // A rede voltou: a próxima consulta avisa.
        await result.current.refetch()
        await waitFor(() => expect(toast.warning).toHaveBeenCalledWith("Arroz Tio João já tem 12 fotos; as novas não foram guardadas."))
        expect(toast.success).toHaveBeenCalledWith("Arroz Tio João: +1 pacote na despensa")
        expect(interval(query)).toBe(false)
        // Avisado uma vez só: consultas seguintes não pedem de novo.
        await result.current.refetch()
        expect(fakeApiState.calls.filter((call) => call.url === "/despensa/envio/gravado")).toHaveLength(2)
        expect(toast.success).toHaveBeenCalledTimes(1)
    })

    it("confirmação demorando não atrasa o envio: uma foto gravada nesse meio continua na tela depois que ela chega", async () => {
        const arroz = pantryItem({ id: "arroz", nome: "Arroz Tio João", embalagem: "pacote" })
        fakeApiState.items = [arroz]
        fakeApiState.submission = submissionDto({ id: "s10", status: "processando", modo: "produto" })
        fakeApiState.saveReceipt = { id: "s10", status: "gravado", itemId: "arroz", embalagens: 1, fotosDescartadas: 1 }
        fakeApiState.saveReceiptFailures = 1
        const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
        client.setQueryData(pantryKeys.items({ busca: "", categorias: [] }), [arroz])
        const { result } = renderHook(() => ({ envio: usePantrySubmission("u1"), foto: useAddPantryPhoto() }), { wrapper: ({ children }) => withQuery(children, client) })
        await waitFor(() => expect(result.current.envio.data?.status).toBe("processando"))
        // Outra aba abriu o rascunho s11; a primeira consulta da confirmação falha.
        fakeApiState.submission = submissionDto({ id: "s11", status: "rascunho", revisao: 0 })
        await result.current.envio.refetch()
        await waitFor(() => expect(fakeApiState.calls.filter((call) => call.url === "/despensa/envio/gravado")).toHaveLength(1))
        // A segunda consulta da confirmação fica presa; o envio (revisão 0) é publicado sem esperar por ela.
        let release!: () => void
        fakeApiState.saveReceiptGate = new Promise((resolve) => (release = resolve))
        await act(async () => void (await result.current.envio.refetch()))
        await waitFor(() => expect(fakeApiState.calls.filter((call) => call.url === "/despensa/envio/gravado")).toHaveLength(2))
        expect(result.current.envio.data).toMatchObject({ id: "s11", revisao: 0 })
        // Nesse meio, a pessoa grava uma foto: o rascunho vai para a revisão 1.
        const foto = { id: "f1", tipo: "embalagem" as const, nome: "frente.jpg", mediaType: "image/jpeg", codigos: [], itemNota: null }
        fakeApiState.submission = submissionDto({ id: "s11", status: "rascunho", revisao: 1, fotos: [foto] })
        await act(async () => void (await result.current.foto.mutateAsync({ file: new File([new Uint8Array(4)], "frente.jpg", { type: "image/jpeg" }), tipo: "embalagem", envioId: "s11" })))
        await waitFor(() => expect(result.current.envio.data).toMatchObject({ id: "s11", revisao: 1 }))
        // A confirmação chega: avisa, e a foto e a revisão mais nova continuam na tela.
        await act(async () => release())
        await waitFor(() => expect(toast.warning).toHaveBeenCalledWith("Arroz Tio João já tem 12 fotos; as novas não foram guardadas."))
        expect(result.current.envio.data).toMatchObject({ id: "s11", revisao: 1, fotos: [expect.objectContaining({ id: "f1" })] })
        expect(client.getQueryData(pantryKeys.submission)).toMatchObject({ revisao: 1 })
    })

    it("consulta da confirmação que nunca responde expira e libera a próxima, que avisa sem mexer no rascunho", async () => {
        vi.useFakeTimers({ shouldAdvanceTime: true })
        try {
            const arroz = pantryItem({ id: "arroz", nome: "Arroz Tio João", embalagem: "pacote" })
            fakeApiState.items = [arroz]
            fakeApiState.submission = submissionDto({ id: "s12", status: "processando", modo: "produto" })
            fakeApiState.saveReceipt = { id: "s12", status: "gravado", itemId: "arroz", embalagens: 1, fotosDescartadas: 1 }
            // A primeira consulta da confirmação fica com a conexão aberta, sem resposta.
            fakeApiState.saveReceiptGate = new Promise(() => undefined)
            const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
            client.setQueryData(pantryKeys.items({ busca: "", categorias: [] }), [arroz])
            const { result } = renderHook(() => usePantrySubmission("u1"), { wrapper: ({ children }) => withQuery(children, client) })
            await waitFor(() => expect(result.current.data?.status).toBe("processando"))
            const rascunho = submissionDto({ id: "s13", status: "rascunho", revisao: 2, texto: "arroz" })
            fakeApiState.submission = rascunho
            await act(async () => void (await result.current.refetch()))
            await waitFor(() => expect(fakeApiState.calls.filter((call) => call.url === "/despensa/envio/gravado")).toHaveLength(1))
            // Antes do prazo, a próxima consulta do envio não abre outra (a primeira ainda está em curso).
            await act(async () => void (await result.current.refetch()))
            expect(fakeApiState.calls.filter((call) => call.url === "/despensa/envio/gravado")).toHaveLength(1)
            // Passado o prazo, a trava sai; a API voltou: a próxima consulta busca de novo e avisa.
            fakeApiState.saveReceiptGate = Promise.resolve()
            await act(async () => void vi.advanceTimersByTime(SAVE_RECEIPT_TIMEOUT_MS + 1))
            await act(async () => void (await result.current.refetch()))
            await waitFor(() => expect(toast.warning).toHaveBeenCalledWith("Arroz Tio João já tem 12 fotos; as novas não foram guardadas."))
            expect(toast.success).toHaveBeenCalledWith("Arroz Tio João: +1 pacote na despensa")
            expect(fakeApiState.calls.filter((call) => call.url === "/despensa/envio/gravado")).toHaveLength(2)
            expect(client.getQueryData(pantryKeys.submission)).toEqual(rascunho)
        } finally {
            vi.useRealTimers()
        }
    })

    it("envio de produto que some sem confirmação (cancelado em outra aba): nada é anunciado", async () => {
        fakeApiState.submission = submissionDto({ id: "s7", status: "processando", modo: "produto" })
        const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
        const { result } = renderHook(() => usePantrySubmission("u1"), { wrapper: ({ children }) => withQuery(children, client) })
        await waitFor(() => expect(result.current.data?.status).toBe("processando"))
        fakeApiState.submission = null
        await result.current.refetch()
        await waitFor(() => expect(fakeApiState.calls.some((call) => call.url === "/despensa/envio/gravado")).toBe(true))
        expect(toast.success).not.toHaveBeenCalled()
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
