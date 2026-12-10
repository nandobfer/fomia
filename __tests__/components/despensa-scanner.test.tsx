/**
 * @vitest-environment happy-dom
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { framerMotionMock } from "../helpers/framer-motion"
import { fakeApi, fakeApiState, pantryItem, resetFakeApi, reviewItem, submissionDto, withQuery } from "../helpers/despensa-api"

/**
 * Escaneador: câmera e decodificador simulados. Código cadastrado (quantidade começa em 1, soma, aviso e volta a ler),
 * item que sumiu (404), código desconhecido (duas fotos, envio em andamento, retomada), repetição bloqueada, câmera
 * desligada fora da tela e erros de câmera com "Digitar código".
 */

const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }))
/** Códigos que o decodificador "vê" em cada quadro. */
const frame = vi.hoisted(() => ({ codes: [] as string[] }))
vi.mock("sonner", () => ({ toast }))
vi.mock("framer-motion", () => framerMotionMock())
vi.mock("@/lib/api", async (original) => ({ ...(await original<typeof import("@/lib/api")>()), api: fakeApi }))
vi.mock("@/lib/pusher/client", () => ({ isPusherClientAvailable: () => false, acquireChannel: vi.fn(), releaseChannel: vi.fn() }))
vi.mock("next/link", async () => {
    const React = await import("react")
    return { default: ({ href, className, children }: { href: string; className?: string; children: React.ReactNode }) => React.createElement("a", { href, className }, children) }
})
vi.mock("@/features/despensa/scanner/detector", () => ({
    ZXING_WASM_PATH: "/vendor/zxing/zxing_reader.wasm",
    createCodeDetector: async () => ({ detect: async () => frame.codes.map((rawValue) => ({ rawValue })) }),
}))

const { PantryScannerScreen } = await import("@/features/despensa/components/PantryScannerScreen")
const { ScannedUnknownSheet } = await import("@/features/despensa/components/ScannedUnknownSheet")

const CODIGO = "7891000100103"
let tracks: { stop: ReturnType<typeof vi.fn> }[] = []
const getUserMedia = vi.fn(async () => {
    const track = { stop: vi.fn() }
    tracks.push(track)
    // O `srcObject` do happy-dom só aceita um `MediaStream` de verdade.
    const stream = new MediaStream()
    Object.defineProperty(stream, "getTracks", { value: () => [track] })
    return stream
})
const activeTracks = () => tracks.filter((track) => track.stop.mock.calls.length === 0).length
const setVisibility = (state: "visible" | "hidden") => {
    Object.defineProperty(document, "visibilityState", { configurable: true, get: () => state })
    document.dispatchEvent(new Event("visibilitychange"))
}
const lookups = () => fakeApiState.calls.filter((call) => call.url.startsWith("/despensa/itens?codigo="))
const renderScanner = () => render(withQuery(<PantryScannerScreen userId="u1" />))

describe("Escaneador", () => {
    beforeEach(() => {
        resetFakeApi()
        vi.clearAllMocks()
        tracks = []
        frame.codes = []
        Object.defineProperty(navigator, "mediaDevices", { configurable: true, value: { getUserMedia } })
        Object.defineProperty(window, "isSecureContext", { configurable: true, value: true })
        Object.defineProperty(HTMLMediaElement.prototype, "readyState", { configurable: true, get: () => 4 })
        Object.defineProperty(HTMLMediaElement.prototype, "play", { configurable: true, value: vi.fn(async () => undefined) })
        setVisibility("visible")
    })
    afterEach(() => {
        cleanup()
        vi.unstubAllGlobals()
    })

    it("mostra só a câmera com o overlay rotulado, a linha de varredura parada com movimento reduzido e os botões de 44 px", async () => {
        renderScanner()
        expect(screen.getByRole("region", { name: "Escaneador de código de barras" })).toBeTruthy()
        expect(screen.getByText("Aponte para o código de barras")).toBeTruthy()
        const line = await screen.findByTestId("scanner-line")
        expect(line.className).toContain("animate-scan-line")
        expect(line.className).toContain("motion-reduce:animate-none")
        expect(screen.getByRole("link", { name: "Voltar" }).getAttribute("href")).toBe("/minha-despensa")
        expect(screen.getByRole("link", { name: "Voltar" }).className).toContain("h-11")
        expect(screen.getByRole("button", { name: "Digitar código" }).className).toContain("h-11")
        // A mesma abertura da foto: a traseira exigida e 1080p, para o leitor ter pixels por barra.
        expect(getUserMedia).toHaveBeenCalledWith({ video: { facingMode: { exact: "environment" }, width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: false })
    })

    it("sem a traseira (OverconstrainedError/NotFoundError), relaxa para ideal; permissão negada não tenta de novo", async () => {
        for (const name of ["OverconstrainedError", "NotFoundError"]) {
            getUserMedia.mockClear()
            getUserMedia.mockRejectedValueOnce(Object.assign(new Error(name), { name }))
            renderScanner()
            await screen.findByTestId("scanner-line")
            expect(getUserMedia.mock.calls.map((call) => ((call as unknown as [MediaStreamConstraints])[0].video as MediaTrackConstraints).facingMode)).toEqual([
                { exact: "environment" },
                { ideal: "environment" },
            ])
            cleanup()
        }
        getUserMedia.mockClear()
        getUserMedia.mockRejectedValueOnce(Object.assign(new Error("NotAllowedError"), { name: "NotAllowedError" }))
        renderScanner()
        expect(await screen.findByText("Permita o acesso à câmera para escanear.")).toBeTruthy()
        expect(getUserMedia).toHaveBeenCalledTimes(1)
    })

    it("código cadastrado: painel com a quantidade em 1 (o − para em 1), soma, avisa e volta a ler", async () => {
        const arroz = pantryItem({ nome: "Arroz", quantidade: 2, embalagem: "pacote", conteudoValor: 5, conteudoUnidade: "kg", codigoBarras: CODIGO, marca: "Tio" })
        fakeApiState.items = [arroz]
        renderScanner()
        frame.codes = [CODIGO]
        const sheet = await screen.findByTestId("scanned-item-sheet", {}, { timeout: 2000 })
        // Painel aberto: a câmera para.
        await waitFor(() => expect(activeTracks()).toBe(0))
        expect(within(sheet).getByText("pacote de 5 kg")).toBeTruthy()
        expect(within(sheet).getByText("Tio")).toBeTruthy()
        const field = within(sheet).getByLabelText("Quantidade (pacotes)") as HTMLInputElement
        expect(field.value).toBe("1")
        expect((within(sheet).getByRole("button", { name: "Diminuir (pacotes)" }) as HTMLButtonElement).disabled).toBe(true)
        fireEvent.click(within(sheet).getByRole("button", { name: "Aumentar (pacotes)" }))
        fireEvent.click(screen.getByRole("button", { name: "Adicionar" }))
        await waitFor(() => expect(fakeApiState.calls.some((call) => call.url === `/despensa/itens/${arroz.id}/adicionar`)).toBe(true))
        expect(fakeApiState.calls.find((call) => call.url.endsWith("/adicionar"))!.body).toEqual({ embalagens: 2, codigo: CODIGO })
        await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Arroz: +2 pacotes na despensa"))
        await waitFor(() => expect(screen.queryByTestId("scanned-item-sheet")).toBeNull())
        // Volta a ler, e o mesmo código (ainda no quadro) não dispara de novo.
        await waitFor(() => expect(activeTracks()).toBe(1))
        const before = lookups().length
        await act(() => new Promise((resolve) => setTimeout(resolve, 600)))
        expect(lookups().length).toBe(before)
        // Um código diferente dispara na hora.
        frame.codes = [CODIGO, "7890000000001"]
        await waitFor(() => expect(lookups().some((call) => call.url.endsWith("7890000000001"))).toBe(true), { timeout: 2000 })
    })

    it("sem internet: avisa a falta de conexão, não fica em «buscando» e continua lendo (FOM-9)", async () => {
        Object.defineProperty(navigator, "onLine", { configurable: true, get: () => false })
        try {
            fakeApiState.items = [pantryItem({ codigoBarras: CODIGO })]
            renderScanner()
            frame.codes = [CODIGO]
            await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Sem conexão com a internet. Confira sua rede e tente de novo."), { timeout: 2000 })
            expect(lookups()).toHaveLength(0)
            expect(screen.queryByTestId("scanned-item-sheet")).toBeNull()
            expect(activeTracks()).toBe(1)
        } finally {
            Object.defineProperty(navigator, "onLine", { configurable: true, get: () => true })
        }
    })

    it("item removido em outra aba: Adicionar recebe 404, o painel fecha e avisa", async () => {
        fakeApiState.items = [pantryItem({ id: "x1", codigoBarras: CODIGO })]
        renderScanner()
        frame.codes = [CODIGO]
        await screen.findByTestId("scanned-item-sheet", {}, { timeout: 2000 })
        fakeApiState.items = []
        fireEvent.click(screen.getByRole("button", { name: "Adicionar" }))
        await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Este item não está mais na despensa."))
        await waitFor(() => expect(screen.queryByTestId("scanned-item-sheet")).toBeNull())
    })

    it("código desconhecido com um envio em andamento: avisa e oferece ir para a despensa", async () => {
        fakeApiState.submission = submissionDto({ status: "conferencia", propostas: [reviewItem()] })
        renderScanner()
        frame.codes = [CODIGO]
        const sheet = await screen.findByTestId("scanned-unknown-sheet", {}, { timeout: 2000 })
        expect(within(sheet).getByText(/Há um envio em andamento na despensa/)).toBeTruthy()
        expect(within(sheet).getByRole("link", { name: "Ir para a despensa" }).getAttribute("href")).toBe("/minha-despensa")
    })

    it("código desconhecido sem envio: pede Embalagem e Rótulo, e Ler com IA só libera com as duas", async () => {
        renderScanner()
        frame.codes = [CODIGO]
        const sheet = await screen.findByTestId("scanned-unknown-sheet", {}, { timeout: 2000 })
        expect(within(sheet).getByText("Embalagem")).toBeTruthy()
        expect(within(sheet).getByText("Rótulo")).toBeTruthy()
        expect((screen.getByRole("button", { name: /Ler com IA/ }) as HTMLButtonElement).disabled).toBe(true)
        // Fechar antes de enviar fotos não cria nada.
        fireEvent.click(screen.getByRole("button", { name: "Fechar" }))
        await waitFor(() => expect(screen.queryByTestId("scanned-unknown-sheet")).toBeNull())
        expect(fakeApiState.calls.filter((call) => call.method !== "get")).toEqual([])
    })

    it("envio com produto escaneado pendente: reabre o painel dele; com as duas fotos, lê com IA", async () => {
        const foto = (id: string, papel: "embalagem" | "rotulo") => ({ id, tipo: "embalagem" as const, nome: `${id}.jpg`, mediaType: "image/jpeg", papel })
        fakeApiState.submission = submissionDto({ escaneado: { codigo: CODIGO }, fotos: [foto("f1", "embalagem")], revisao: 4 })
        renderScanner()
        const sheet = await screen.findByTestId("scanned-unknown-sheet")
        expect(screen.getByText(`Código ${CODIGO}`)).toBeTruthy()
        expect((screen.getByRole("button", { name: /Ler com IA/ }) as HTMLButtonElement).disabled).toBe(true)
        expect(within(sheet).getByText("Envie as duas fotos para ler com IA.")).toBeTruthy()
        cleanup()
        fakeApiState.submission = submissionDto({ escaneado: { codigo: CODIGO }, fotos: [foto("f1", "embalagem"), foto("r1", "rotulo")], revisao: 5 })
        renderScanner()
        const read = await screen.findByRole("button", { name: /Ler com IA/ })
        await waitFor(() => expect((read as HTMLButtonElement).disabled).toBe(false))
        fireEvent.click(read)
        await waitFor(() => expect(fakeApiState.calls.find((call) => call.url === "/despensa/envio/ler")?.body).toEqual({ texto: "", id: "s1", revisao: 5 }))
    })

    it("fechar com fotos ainda não lidas pede para descartar só as fotos deste produto", async () => {
        fakeApiState.submission = submissionDto({ escaneado: { codigo: CODIGO }, fotos: [{ id: "f1", tipo: "embalagem", nome: "f1.jpg", mediaType: "image/jpeg", papel: "embalagem" }], revisao: 4 })
        renderScanner()
        await screen.findByTestId("scanned-unknown-sheet")
        fireEvent.click(screen.getByRole("button", { name: "Fechar" }))
        const dialog = await screen.findByRole("alertdialog")
        expect(within(dialog).getByText("Descartar as fotos deste produto?")).toBeTruthy()
        fireEvent.click(within(dialog).getByRole("button", { name: "Descartar" }))
        await waitFor(() => expect(fakeApiState.calls.some((call) => call.method === "delete" && call.url === "/despensa/envio/escaneado?id=s1&revisao=4")).toBe(true))
    })

    it("outro produto pendente: oferece continuar ou descartar as fotos com confirmação", async () => {
        const submission = submissionDto({ escaneado: { codigo: CODIGO }, revisao: 4 })
        const onClose = vi.fn()
        const onSwitch = vi.fn()
        render(withQuery(<ScannedUnknownSheet codigo="12345678" open submission={submission} available stale={false} existing={[]} categories={[]} onClose={onClose} onSwitch={onSwitch} />))
        fireEvent.click(screen.getByRole("button", { name: `Continuar o produto ${CODIGO}` }))
        expect(onSwitch).toHaveBeenCalledWith(CODIGO)
        fireEvent.click(screen.getByRole("button", { name: `Descartar as fotos do produto ${CODIGO}` }))
        // Nada muda antes de confirmar (a leitura da configuração da câmera não conta).
        expect(fakeApiState.calls.filter((call) => call.method !== "get")).toEqual([])
        fireEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Descartar" }))
        await waitFor(() => expect(fakeApiState.calls).toContainEqual({ method: "delete", url: "/despensa/envio/escaneado?id=s1&revisao=4" }))
        await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull())
        expect(onClose).not.toHaveBeenCalled()
    })

    it("conferência do produto no painel: Adicionar salva com o aviso do escaneador", async () => {
        const cafe = reviewItem({ nome: "Café", codigoBarras: CODIGO, fotos: ["frente"] })
        fakeApiState.submission = submissionDto({ status: "conferencia", escaneado: { codigo: CODIGO }, propostas: [cafe], fotos: [{ id: "frente", tipo: "embalagem", papel: "embalagem", nome: "frente.jpg", mediaType: "image/jpeg" }] })
        renderScanner()
        await screen.findByTestId("scanned-unknown-sheet")
        const add = await screen.findByRole("button", { name: "Adicionar" })
        fireEvent.click(add)
        await waitFor(() => expect(fakeApiState.calls.find((call) => call.url === "/despensa/envio/salvar")?.body).toMatchObject({ escaneado: cafe.chave }))
        await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Café adicionado à despensa"))
    })

    it("câmera desligada com a aba em segundo plano e ao sair da página; reabre ao voltar", async () => {
        const view = renderScanner()
        await waitFor(() => expect(activeTracks()).toBe(1))
        act(() => setVisibility("hidden"))
        await waitFor(() => expect(activeTracks()).toBe(0))
        act(() => setVisibility("visible"))
        await waitFor(() => expect(activeTracks()).toBe(1))
        act(() => window.dispatchEvent(new Event("pagehide")))
        expect(activeTracks()).toBe(0)
        act(() => window.dispatchEvent(new Event("pageshow")))
        await waitFor(() => expect(activeTracks()).toBe(1))
        view.unmount()
        expect(activeTracks()).toBe(0)
    })

    it.each([
        ["NotAllowedError", "Permita o acesso à câmera para escanear."],
        ["NotFoundError", "Nenhuma câmera encontrada."],
        ["NotReadableError", "Não foi possível abrir a câmera."],
    ])("erro %s: mensagem própria e Digitar código", async (name, message) => {
        getUserMedia.mockRejectedValueOnce(Object.assign(new Error(name), { name }))
        // Sem lente nenhuma, a reserva (`ideal`) também falha.
        if (name === "NotFoundError") getUserMedia.mockRejectedValueOnce(Object.assign(new Error(name), { name }))
        renderScanner()
        expect(await screen.findByText(message)).toBeTruthy()
        expect(screen.getByRole("button", { name: "Digitar código" })).toBeTruthy()
    })

    it("sem HTTPS: digita um código novo e envia Embalagem e Rótulo pela Galeria antes de ler", async () => {
        Object.defineProperty(window, "isSecureContext", { configurable: true, value: false })
        vi.stubGlobal("crypto", { getRandomValues: crypto.getRandomValues.bind(crypto) })
        const draft = submissionDto({ id: "novo-rascunho", revisao: 0 })
        const post = fakeApi.post.getMockImplementation()!
        fakeApi.post.mockImplementationOnce(async (url, body) => {
            fakeApiState.submission = draft
            return post(url, body)
        })
        const receivePhoto = (id: string) => async (url: string, body?: unknown) => {
            const form = body as FormData
            const papel = form.get("papel")
            const file = form.get("foto") as File
            const current = fakeApiState.submission!
            fakeApiState.submission = {
                ...current,
                revisao: current.revisao + 1,
                escaneado: { codigo: String(form.get("codigoEscaneado")) },
                fotos: [...current.fotos, { id, tipo: "embalagem", nome: file.name, mediaType: file.type, papel: papel === "embalagem" || papel === "rotulo" ? papel : null }],
            }
            return post(url, body)
        }
        fakeApi.post.mockImplementationOnce(receivePhoto("frente")).mockImplementationOnce(receivePhoto("rotulo"))
        renderScanner()
        expect(await screen.findByText("A câmera só funciona em conexão segura (HTTPS).")).toBeTruthy()
        expect(getUserMedia).not.toHaveBeenCalled()
        fireEvent.click(screen.getByRole("button", { name: "Digitar código" }))
        fireEvent.change(await screen.findByLabelText("Código de barras"), { target: { value: CODIGO } })
        fireEvent.click(screen.getByRole("button", { name: "Buscar" }))
        const read = await screen.findByRole<HTMLButtonElement>("button", { name: "Ler com IA" })
        const uploads = () => fakeApiState.calls.filter((call) => call.url === "/despensa/envio/fotos").map((call) => call.body as FormData)
        const selectPhoto = (label: string, name: string) => fireEvent.change(screen.getByLabelText(`${label}: Galeria`), { target: { files: [new File(["jpeg"], name, { type: "image/jpeg" })] } })
        expect(read.disabled).toBe(true)
        selectPhoto("Embalagem", "frente.jpg")
        await screen.findByRole("button", { name: "Remover frente.jpg" })
        expect(read.disabled).toBe(true)
        selectPhoto("Rótulo", "rotulo.jpg")
        await waitFor(() => expect(read.disabled).toBe(false))
        expect(fakeApiState.calls.filter((call) => call.method === "post" && call.url === "/despensa/envio")).toHaveLength(1)
        expect(uploads().map((form) => [form.get("envioId"), form.get("codigoEscaneado"), form.get("papel"), form.get("tipo"), (form.get("foto") as File).name])).toEqual([
            [draft.id, CODIGO, "embalagem", "embalagem", "frente.jpg"],
            [draft.id, CODIGO, "rotulo", "embalagem", "rotulo.jpg"],
        ])
        fireEvent.click(read)
        await waitFor(() => expect(fakeApiState.calls.find((call) => call.url === "/despensa/envio/ler")?.body).toEqual({ id: draft.id, revisao: 2, texto: "" }))
    })

    it("Digitar código: foco no campo, valida de 8 a 14 dígitos e segue o fluxo de um código lido", async () => {
        fakeApiState.items = [pantryItem({ codigoBarras: "12345678" })]
        renderScanner()
        const trigger = screen.getByRole("button", { name: "Digitar código" })
        expect(trigger.getAttribute("aria-expanded")).toBe("false")
        fireEvent.click(trigger)
        const field = (await screen.findByLabelText("Código de barras")) as HTMLInputElement
        await waitFor(() => expect(document.activeElement).toBe(field))
        expect(trigger.getAttribute("aria-expanded")).toBe("true")
        fireEvent.change(field, { target: { value: "1234" } })
        fireEvent.click(screen.getByRole("button", { name: "Buscar" }))
        expect(screen.getByText("Código inválido")).toBeTruthy()
        expect(lookups()).toEqual([])
        fireEvent.change(field, { target: { value: "12345678" } })
        fireEvent.click(screen.getByRole("button", { name: "Buscar" }))
        await screen.findByTestId("scanned-item-sheet")
        expect(lookups().map((call) => call.url)).toEqual(["/despensa/itens?codigo=12345678"])
    })
})
