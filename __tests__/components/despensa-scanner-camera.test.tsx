/**
 * @vitest-environment happy-dom
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { framerMotionMock } from "../helpers/framer-motion"
import { fakeApi, fakeApiState, resetFakeApi, withQuery } from "../helpers/despensa-api"

/**
 * Câmera do escaneador como a da foto: zoom do sensor (abre em 2×) ou digital, pinça, duplo toque de volta a 2×, foco
 * ao tocar com o anel, botões que continuam clicáveis sobre a camada de gestos e a dica de distância sem leitura.
 */

type FakeCode = string | { rawValue: string; boundingBox: { x: number; y: number; width: number; height: number } }
const frame = vi.hoisted(() => ({ codes: [] as FakeCode[] }))
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }))
vi.mock("framer-motion", () => framerMotionMock())
vi.mock("@/lib/api", async (original) => ({ ...(await original<typeof import("@/lib/api")>()), api: fakeApi }))
vi.mock("@/lib/pusher/client", () => ({ isPusherClientAvailable: () => false, acquireChannel: vi.fn(), releaseChannel: vi.fn() }))
vi.mock("next/link", async () => {
    const React = await import("react")
    return { default: ({ href, className, children }: { href: string; className?: string; children: React.ReactNode }) => React.createElement("a", { href, className }, children) }
})
vi.mock("@/features/despensa/scanner/detector", () => ({
    ZXING_WASM_PATH: "/vendor/zxing/zxing_reader.wasm",
    createCodeDetector: async () => ({ detect: async () => frame.codes.map((code) => (typeof code === "string" ? { rawValue: code } : code)) }),
}))

const { PantryScannerScreen } = await import("@/features/despensa/components/PantryScannerScreen")
const { FOCUS_RESTART_MS } = await import("@/lib/camera")
const { SCANNER_DISTANCE_HINT, SCANNER_INSTRUCTION, SCANNER_TOO_CLOSE, scannerDistanceHint } = await import("@/features/despensa/components/ScannerOverlay")

interface FakeTrack {
    stop: ReturnType<typeof vi.fn>
    getCapabilities: () => Record<string, unknown>
    getSettings: () => Record<string, unknown>
    applyConstraints: ReturnType<typeof vi.fn>
}

let tracks: FakeTrack[] = []
let capabilities: Record<string, unknown> = {}
let supported: Record<string, boolean> = {}
/** O sensor recusa o primeiro pedido de zoom (a abertura em 2×). */
let refuseFirstZoom = false
/** O navegador resolve o pedido de zoom, mas o sensor continua em 1× (`getSettings().zoom`). */
let sensorStuck = false
const getUserMedia = vi.fn(async (constraints: MediaStreamConstraints) => {
    // Como no Chromium, o zoom do sensor só aparece quando a abertura pediu acesso a ele.
    const { zoom, ...rest } = capabilities
    const exposed = (constraints.video as { zoom?: unknown }).zoom === true && zoom ? { ...rest, zoom } : rest
    const applyConstraints = vi.fn(async (wanted: { advanced?: { zoom?: number }[] }) => {
        if (refuseFirstZoom && wanted.advanced?.[0]?.zoom !== undefined) {
            refuseFirstZoom = false
            throw Object.assign(new Error("OverconstrainedError"), { name: "OverconstrainedError" })
        }
    })
    const track: FakeTrack = { stop: vi.fn(), getCapabilities: () => exposed, getSettings: () => (sensorStuck ? { zoom: 1 } : {}), applyConstraints }
    tracks.push(track)
    const stream = new MediaStream()
    Object.defineProperty(stream, "getTracks", { value: () => [track] })
    Object.defineProperty(stream, "getVideoTracks", { value: () => [track] })
    return stream
})

const renderScanner = () => render(withQuery(<PantryScannerScreen userId="u1" />))
const preview = () => screen.getByTestId("scanner-preview")
const video = () => screen.getByTestId("scanner-video") as HTMLVideoElement
const zoomCalls = () => tracks[0]!.applyConstraints.mock.calls.map(([constraints]) => constraints as { advanced: { zoom?: number }[] }).filter((constraints) => constraints.advanced[0]?.zoom !== undefined)
const waitRunning = () => screen.findByTestId("scanner-line")
const sizePreview = (width: number, height: number) =>
    vi.spyOn(preview(), "getBoundingClientRect").mockReturnValue({ x: 0, y: 0, left: 0, top: 0, right: width, bottom: height, width, height, toJSON: () => ({}) } as DOMRect)
const touch = (type: "pointerDown" | "pointerMove" | "pointerUp", pointerId: number, clientX: number, clientY: number) =>
    fireEvent[type](preview(), { pointerId, clientX, clientY, pointerType: "touch", button: 0, isPrimary: pointerId === 1 })
const tap = (x: number, y: number) => {
    touch("pointerDown", 1, x, y)
    touch("pointerUp", 1, x, y)
}
const pinch = (scale: number) => {
    touch("pointerDown", 1, 100, 400)
    touch("pointerDown", 2, 200, 400)
    touch("pointerMove", 2, 100 + 100 * scale, 400)
    touch("pointerUp", 2, 100 + 100 * scale, 400)
    touch("pointerUp", 1, 100, 400)
}
const nextFrame = () => act(async () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve())))

const rect = (left: number, top: number, width: number, height: number) => ({ x: left, y: top, left, top, right: left + width, bottom: top + height, width, height, toJSON: () => ({}) }) as DOMRect
/**
 * Medidas de um celular em retrato antes da abertura: prévia 390×844 e mira 342 px (px-6). Com o quadro 1080×1920, a
 * mira cobre ~72% da largura do quadro.
 */
const layoutPhone = (aimTop = 326) =>
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
        const id = this.getAttribute("data-testid")
        if (id === "scanner-preview") return rect(0, 0, 390, 844)
        if (id === "scanner-frame") return rect(24, aimTop, 342, 192)
        return rect(0, 0, 0, 0)
    })

/** Imagem que o canvas da nitidez devolve: barras nítidas ou lisa (conta como borrada). */
const canvasImage = vi.hoisted(() => ({ sharp: false, samples: 0 }))
const sampleImage = (width: number, height: number) => {
    const data = new Uint8ClampedArray(width * height * 4)
    for (let i = 0; i < width * height; i++) {
        const tone = canvasImage.sharp && Math.floor((i % width) / 3) % 3 === 0 ? 20 : 230
        data[i * 4] = data[i * 4 + 1] = data[i * 4 + 2] = canvasImage.sharp ? tone : 128
        data[i * 4 + 3] = 255
    }
    return { data, width, height }
}
const fakeCanvas = () =>
    Object.defineProperty(HTMLCanvasElement.prototype, "getContext", {
        configurable: true,
        value: () => ({
            drawImage: vi.fn(),
            getImageData: (_x: number, _y: number, width: number, height: number) => {
                canvasImage.samples++
                return sampleImage(width, height)
            },
        }),
    })
const focusModeCalls = (mode: string) => tracks[0]!.applyConstraints.mock.calls.filter(([constraints]) => (constraints as { advanced: { focusMode?: string }[] }).advanced[0]?.focusMode === mode).length

describe("Câmera do escaneador", () => {
    beforeEach(() => {
        resetFakeApi()
        vi.clearAllMocks()
        tracks = []
        capabilities = {}
        supported = {}
        refuseFirstZoom = false
        sensorStuck = false
        frame.codes = []
        Object.defineProperty(navigator, "mediaDevices", { configurable: true, value: { getUserMedia, getSupportedConstraints: () => supported } })
        Object.defineProperty(window, "isSecureContext", { configurable: true, value: true })
        Object.defineProperty(HTMLMediaElement.prototype, "readyState", { configurable: true, get: () => 4 })
        Object.defineProperty(HTMLMediaElement.prototype, "play", { configurable: true, value: vi.fn(async () => undefined) })
        Object.defineProperty(HTMLVideoElement.prototype, "videoWidth", { configurable: true, get: () => 1080 })
        Object.defineProperty(HTMLVideoElement.prototype, "videoHeight", { configurable: true, get: () => 1920 })
        Object.defineProperty(HTMLCanvasElement.prototype, "getContext", { configurable: true, value: () => null })
        canvasImage.sharp = false
        canvasImage.samples = 0
        window.history.replaceState(null, "", "/minha-despensa/escanear")
    })
    afterEach(() => {
        // Primeiro os spies (o de setTimeout guarda o falso), depois o relógio real.
        vi.restoreAllMocks()
        vi.useRealTimers()
        cleanup()
    })

    it("com zoom do sensor: abre em 2×, a pinça aplica no sensor com o fator na tela e o duplo toque volta a 2×", async () => {
        capabilities = { zoom: { min: 1, max: 8, step: 0.1 } }
        supported = { zoom: true }
        renderScanner()
        await waitRunning()
        expect((getUserMedia.mock.calls[0]![0].video as { zoom?: unknown }).zoom).toBe(true)
        await waitFor(() => expect(zoomCalls()).toEqual([{ advanced: [{ zoom: 2 }] }]))
        sizePreview(390, 844)
        pinch(2)
        await waitFor(() => expect(zoomCalls().at(-1)).toEqual({ advanced: [{ zoom: 4 }] }))
        expect(screen.getByTestId("camera-zoom-badge").textContent).toBe("4,0×")
        expect(video().style.transform).toBe("")
        tap(50, 50)
        tap(52, 52)
        await nextFrame()
        await waitFor(() => expect(zoomCalls().at(-1)).toEqual({ advanced: [{ zoom: 2 }] }))
    })

    it("sensor que só chega a 1,5×: abre no máximo dele", async () => {
        capabilities = { zoom: { min: 1, max: 1.5, step: 0.1 } }
        supported = { zoom: true }
        renderScanner()
        await waitRunning()
        await waitFor(() => expect(zoomCalls()).toEqual([{ advanced: [{ zoom: 1.5 }] }]))
    })

    it("sensor que recusa a abertura em 2×: a prévia fica em 2× digitais, não em 1×", async () => {
        capabilities = { zoom: { min: 1, max: 8, step: 0.1 } }
        supported = { zoom: true }
        refuseFirstZoom = true
        renderScanner()
        await waitRunning()
        await waitFor(() => expect(video().style.transform).toBe("scale(2)"))
        expect(zoomCalls()).toEqual([{ advanced: [{ zoom: 2 }] }])
    })

    it("navegador que resolve o pedido de 2× mas deixa o sensor em 1×: a prévia vai para 2× digitais", async () => {
        capabilities = { zoom: { min: 1, max: 8, step: 0.1 } }
        supported = { zoom: true }
        sensorStuck = true
        renderScanner()
        await waitRunning()
        await waitFor(() => expect(video().style.transform).toBe("scale(2)"))
        expect(zoomCalls()).toEqual([{ advanced: [{ zoom: 2 }] }])
    })

    it("com step 1, o sensor que fica em 1× (um passo abaixo do pedido) não conta como 2×: a prévia vai para 2× digitais", async () => {
        capabilities = { zoom: { min: 1, max: 8, step: 1 } }
        supported = { zoom: true }
        sensorStuck = true
        renderScanner()
        await waitRunning()
        await waitFor(() => expect(video().style.transform).toBe("scale(2)"))
        expect(zoomCalls()).toEqual([{ advanced: [{ zoom: 2 }] }])
    })

    it("código que o zoom digital tirou da prévia não abre produto; o visível abre", async () => {
        const lookups = () => fakeApiState.calls.filter((call) => call.url.startsWith("/despensa/itens?codigo=")).map((call) => call.url)
        renderScanner()
        await waitRunning()
        expect(video().style.transform).toBe("scale(2)")
        sizePreview(390, 844)
        // Quadro 1080×1920 numa prévia 390×844: em 1× aparecem x de ~96 a ~984; em 2×, de ~318 a ~762.
        const hidden = { rawValue: "7891000100103", boundingBox: { x: 90, y: 950, width: 20, height: 20 } }
        const shown = { rawValue: "7890000000001", boundingBox: { x: 530, y: 950, width: 20, height: 20 } }
        frame.codes = [hidden]
        await act(() => new Promise((resolve) => setTimeout(resolve, 700)))
        expect(lookups()).toEqual([])
        frame.codes = [hidden, shown]
        await waitFor(() => expect(lookups().some((url) => url.endsWith("7890000000001"))).toBe(true), { timeout: 2000 })
        expect(lookups().some((url) => url.endsWith("7891000100103"))).toBe(false)
    })

    it("fechar um painel não traz de volta o anel nem o fator da câmera anterior", async () => {
        capabilities = { focusMode: ["continuous"] }
        renderScanner()
        await waitRunning()
        sizePreview(390, 844)
        tap(195, 422)
        pinch(1.5)
        expect(screen.getByTestId("camera-focus-ring")).toBeTruthy()
        expect(screen.getByTestId("camera-zoom-badge")).toBeTruthy()
        fireEvent.click(screen.getByRole("button", { name: "Digitar código" }))
        const field = await screen.findByLabelText("Código de barras")
        await waitFor(() => expect(tracks[0]!.stop).toHaveBeenCalled())
        fireEvent.keyDown(field, { key: "Escape" })
        await waitFor(() => expect(tracks).toHaveLength(2))
        await waitRunning()
        await act(async () => undefined)
        expect(screen.queryByTestId("camera-focus-ring")).toBeNull()
        expect(screen.queryByTestId("camera-zoom-badge")).toBeNull()
    })

    it("sem zoom do sensor: a prévia abre em scale(2), o digital não passa de 2× (a prévia amoleceria) e o duplo toque volta a 2×", async () => {
        renderScanner()
        await waitRunning()
        expect(video().style.transform).toBe("scale(2)")
        sizePreview(390, 844)
        pinch(1.5)
        await waitFor(() => expect(screen.getByTestId("camera-zoom-badge").textContent).toBe("2,0×"))
        expect(video().style.transform).toBe("scale(2)")
        pinch(0.5)
        await waitFor(() => expect(video().style.transform).toBe(""))
        expect(screen.getByTestId("camera-zoom-badge").textContent).toBe("1,0×")
        tap(50, 50)
        tap(52, 52)
        await waitFor(() => expect(video().style.transform).toBe("scale(2)"))
        expect(tracks[0]!.applyConstraints).not.toHaveBeenCalled()
    })

    it("tocar mostra o anel e foca no ponto do track do leitor", async () => {
        capabilities = { focusMode: ["continuous"] }
        supported = { pointsOfInterest: true }
        renderScanner()
        await waitRunning()
        sizePreview(390, 844)
        tap(195, 422)
        expect(screen.getByTestId("camera-focus-ring")).toBeTruthy()
        expect(tracks[0]!.applyConstraints).toHaveBeenCalledWith({ advanced: [{ focusMode: "continuous", pointsOfInterest: [{ x: 0.5, y: 0.5 }] }] })
    })

    it("o overlay não recebe toques (só os botões), e Digitar código continua abrindo", async () => {
        renderScanner()
        await waitRunning()
        expect(screen.getByTestId("scanner-overlay").className).toContain("pointer-events-none")
        expect(screen.getByRole("link", { name: "Voltar" }).className).toContain("pointer-events-auto")
        const type = screen.getByRole("button", { name: "Digitar código" })
        expect(type.className).toContain("pointer-events-auto")
        fireEvent.click(type)
        expect(await screen.findByLabelText("Código de barras")).toBeTruthy()
    })

    it("dica de distância: aparece depois de 4 s sem leitura, uma leitura adia e com o painel aberto não aparece", async () => {
        // Antes de abrir: o laço de leitura e a espera da dica nascem no relógio simulado.
        vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"], shouldAdvanceTime: true })
        renderScanner()
        await waitRunning()
        const instruction = () => screen.getByTestId("scanner-instruction").textContent
        await act(() => vi.advanceTimersByTimeAsync(3000))
        expect(instruction()).toBe(SCANNER_INSTRUCTION)
        // Um código no quadro (mesmo um que não vale como produto, longo demais, e não abre painel) recomeça a espera.
        frame.codes = ["X".repeat(41)]
        await act(() => vi.advanceTimersByTimeAsync(400))
        frame.codes = []
        await act(() => vi.advanceTimersByTimeAsync(3000))
        expect(instruction()).toBe(SCANNER_INSTRUCTION)
        await act(() => vi.advanceTimersByTimeAsync(1200))
        expect(instruction()).toBe(SCANNER_DISTANCE_HINT)

        // Painel aberto: a câmera desliga e a dica some.
        fireEvent.click(screen.getByRole("button", { name: "Digitar código" }))
        await act(() => vi.advanceTimersByTimeAsync(5000))
        expect(instruction()).toBe(SCANNER_INSTRUCTION)
    })

    it("lente que foca a partir de 20 cm: abre no zoom em que o código enche a mira inteira a ~26 cm (3,8×, não 2×) e o duplo toque volta a ele", async () => {
        capabilities = { zoom: { min: 1, max: 10, step: 0.1 }, focusDistance: { min: 0.2, max: 10 } }
        supported = { zoom: true }
        layoutPhone()
        renderScanner()
        await waitRunning()
        // O passo de 0,1 do sensor deixa a soma em ponto flutuante (1 + 28 × 0,1): confere com folga.
        const zooms = () => zoomCalls().map((call) => call.advanced[0]!.zoom!)
        await waitFor(() => expect(zooms()).toHaveLength(1))
        expect(zooms()[0]).toBeCloseTo(3.8, 6)
        pinch(2)
        await waitFor(() => expect(zooms().at(-1)).toBeCloseTo(7.6, 6))
        tap(50, 50)
        tap(52, 52)
        await nextFrame()
        await waitFor(() => expect(zooms().at(-1)).toBeCloseTo(3.8, 6))
    })

    it("dica de distância com a distância mínima de foco conhecida diz os centímetros", async () => {
        vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"], shouldAdvanceTime: true })
        capabilities = { focusDistance: { min: 0.18, max: 10 } }
        renderScanner()
        await waitRunning()
        await act(() => vi.advanceTimersByTimeAsync(4200))
        expect(screen.getByTestId("scanner-instruction").textContent).toBe(scannerDistanceHint(20))
        expect(scannerDistanceHint(20)).toBe("Não leu? Afaste o celular: esta câmera foca a partir de ~20 cm.")
    })

    it("imagem da mira borrada: 'Muito perto' em 1,5 s, refoco sozinho em 2 s (manual → contínuo) e no máximo um a cada 3 s; nítida, sai o 'Muito perto' e o refoco para", async () => {
        vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"], shouldAdvanceTime: true })
        capabilities = { focusMode: ["continuous", "manual"], focusDistance: { min: 0.2, max: 10 } }
        fakeCanvas()
        layoutPhone()
        renderScanner()
        await waitRunning()
        const instruction = () => screen.getByTestId("scanner-instruction").textContent
        await act(() => vi.advanceTimersByTimeAsync(1000))
        expect(instruction()).toBe(SCANNER_INSTRUCTION)
        await act(() => vi.advanceTimersByTimeAsync(900))
        expect(instruction()).toBe(SCANNER_TOO_CLOSE)
        expect(focusModeCalls("manual")).toBe(0)
        await act(() => vi.advanceTimersByTimeAsync(600))
        expect(focusModeCalls("manual")).toBe(1)
        await act(() => vi.advanceTimersByTimeAsync(200))
        expect(focusModeCalls("continuous")).toBeGreaterThanOrEqual(1)
        await act(() => vi.advanceTimersByTimeAsync(2000))
        expect(focusModeCalls("manual")).toBe(1)
        await act(() => vi.advanceTimersByTimeAsync(1200))
        expect(focusModeCalls("manual")).toBe(2)
        canvasImage.sharp = true
        await act(() => vi.advanceTimersByTimeAsync(400))
        // Passou dos 4 s sem leitura: fica a dica de distância (nítida não é leitura).
        expect(instruction()).toBe(scannerDistanceHint(20))
        await act(() => vi.advanceTimersByTimeAsync(4000))
        expect(focusModeCalls("manual")).toBe(2)
    })

    it("o refoco automático mira o centro real da mira (acima do centro da prévia), pelo mesmo caminho do toque", async () => {
        vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"], shouldAdvanceTime: true })
        capabilities = { focusMode: ["continuous", "manual"], focusDistance: { min: 0.2, max: 10 } }
        supported = { pointsOfInterest: true }
        fakeCanvas()
        // Mira de 192 px a partir de y=200: centro em y=296 de 844 (o centro da prévia é 422).
        layoutPhone(200)
        renderScanner()
        await waitRunning()
        await act(() => vi.advanceTimersByTimeAsync(2700))
        expect(focusModeCalls("manual")).toBe(1)
        const points = tracks[0]!.applyConstraints.mock.calls
            .map(([constraints]) => (constraints as { advanced: { focusMode?: string; pointsOfInterest?: { x: number; y: number }[] }[] }).advanced[0]!)
            .filter((set) => set.focusMode === "continuous" && set.pointsOfInterest)
        expect(points).toHaveLength(1)
        // Sem zoom do sensor, a prévia está em 2× digitais: o ponto da tela cai na metade central do quadro.
        expect(points[0]!.pointsOfInterest![0]!.x).toBeCloseTo(0.5, 3)
        expect(points[0]!.pointsOfInterest![0]!.y).toBeCloseTo(0.25 + 0.5 * (296 / 844), 3)
        expect(points[0]!.pointsOfInterest![0]!.y).toBeLessThan(0.49)
    })

    it("toque logo antes do refoco automático tem prioridade: o automático não cancela o ponto escolhido", async () => {
        vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"], shouldAdvanceTime: true })
        capabilities = { focusMode: ["continuous", "manual"], focusDistance: { min: 0.2, max: 10 } }
        supported = { pointsOfInterest: true }
        fakeCanvas()
        layoutPhone()
        renderScanner()
        await waitRunning()
        await act(() => vi.advanceTimersByTimeAsync(1900))
        expect(focusModeCalls("manual")).toBe(0)
        tap(100, 200)
        expect(focusModeCalls("manual")).toBe(1)
        // A busca do ponto tocado (manual → contínuo com o ponto → centro em 3 s) corre sem o automático no meio.
        await act(() => vi.advanceTimersByTimeAsync(2500))
        expect(focusModeCalls("manual")).toBe(1)
        const tapped = tracks[0]!.applyConstraints.mock.calls.filter(([constraints]) => {
            // O ponto tocado (x=100 de 390) fica à esquerda do centro do quadro; o centro da mira fica em x=0,5.
            const point = (constraints as { advanced: { pointsOfInterest?: { x: number }[] }[] }).advanced[0]?.pointsOfInterest?.[0]
            return point !== undefined && point.x < 0.45
        })
        expect(tapped).toHaveLength(1)
        // Continuando borrada, o automático volta depois do intervalo, contado a partir do toque.
        await act(() => vi.advanceTimersByTimeAsync(1000))
        expect(focusModeCalls("manual")).toBe(2)
    })

    it("o automático espera a janela inteira do toque (reinício + 3 s no ponto): amostra entre 3.000 e 3.150 ms depois do toque não dispara", async () => {
        vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"], shouldAdvanceTime: true })
        capabilities = { focusMode: ["continuous", "manual"], focusDistance: { min: 0.2, max: 10 } }
        supported = { pointsOfInterest: true }
        fakeCanvas()
        layoutPhone()
        renderScanner()
        await waitRunning()
        // Alinha com as amostras (a cada 300 ms): logo depois da 6ª (~1.800 ms), toca 250 ms depois (~2.050 ms).
        while (canvasImage.samples < 6) await act(() => vi.advanceTimersByTimeAsync(10))
        await act(() => vi.advanceTimersByTimeAsync(250))
        tap(100, 200)
        expect(focusModeCalls("manual")).toBe(1)
        // Até a amostra de ~5.100 ms (3.050 ms depois do toque, ainda na janela de 3.150 ms): nada de automático.
        await act(() => vi.advanceTimersByTimeAsync(3060))
        expect(canvasImage.samples).toBe(17)
        expect(focusModeCalls("manual")).toBe(1)
        // Na amostra seguinte, já fora da janela e ainda borrada, o automático volta.
        await act(() => vi.advanceTimersByTimeAsync(300))
        expect(focusModeCalls("manual")).toBe(2)
    })

    it("com o reinício do toque atrasado (250 ms), o automático espera a volta ao centro, que sai antes do próximo refoco", async () => {
        vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"], shouldAdvanceTime: true })
        // O navegador roda o reinício (marcado para 150 ms) só aos 250 ms: a volta ao centro passa para 3.250 ms após o toque.
        const scheduled = globalThis.setTimeout
        vi.spyOn(globalThis, "setTimeout").mockImplementation(((handler: () => void, ms?: number) => scheduled(handler, ms === FOCUS_RESTART_MS ? 250 : ms)) as typeof setTimeout)
        capabilities = { focusMode: ["continuous", "manual"], focusDistance: { min: 0.2, max: 10 } }
        supported = { pointsOfInterest: true }
        fakeCanvas()
        // Mira acima do centro: o refoco automático vai a y≈0,43, e a volta ao centro do toque, a (0,5; 0,5).
        layoutPhone(200)
        renderScanner()
        await waitRunning()
        // Toque 100 ms depois da 6ª amostra (~1.900 ms): a amostra de ~5.100 ms cai 3.200 ms depois do toque, antes da volta.
        while (canvasImage.samples < 6) await act(() => vi.advanceTimersByTimeAsync(10))
        await act(() => vi.advanceTimersByTimeAsync(100))
        tap(100, 200)
        await act(() => vi.advanceTimersByTimeAsync(3210))
        expect(canvasImage.samples).toBe(17)
        expect(focusModeCalls("manual")).toBe(1)
        await act(() => vi.advanceTimersByTimeAsync(300))
        expect(focusModeCalls("manual")).toBe(2)
        const sets = tracks[0]!.applyConstraints.mock.calls.map(([constraints]) => (constraints as { advanced: { focusMode?: string; pointsOfInterest?: { x: number; y: number }[] }[] }).advanced[0]!)
        const restore = sets.findIndex((set) => set.focusMode === "continuous" && set.pointsOfInterest?.[0]?.x === 0.5 && set.pointsOfInterest[0].y === 0.5)
        const automatic = sets.findLastIndex((set) => set.focusMode === "manual")
        expect(restore).toBeGreaterThan(-1)
        expect(restore).toBeLessThan(automatic)
    })

    it("com uma volta ao contínuo do toque ainda sem resposta do track, o automático espera; respondida, ele volta", async () => {
        vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"], shouldAdvanceTime: true })
        capabilities = { focusMode: ["continuous", "manual"], focusDistance: { min: 0.2, max: 10 } }
        supported = { pointsOfInterest: true }
        fakeCanvas()
        layoutPhone()
        renderScanner()
        await waitRunning()
        // O track recusa o contínuo no ponto tocado; a volta ao contínuo sem ponto fica pendente até o teste responder.
        let answer: (() => void) | null = null
        tracks[0]!.applyConstraints.mockImplementation(async (wanted: { advanced?: { focusMode?: string; pointsOfInterest?: unknown }[] }) => {
            const set = wanted.advanced?.[0]
            if (set?.focusMode === "continuous" && set.pointsOfInterest) throw Object.assign(new Error("recusado"), { name: "OverconstrainedError" })
            if (set?.focusMode === "continuous" && answer === null) await new Promise<void>((resolve) => (answer = resolve))
        })
        // Toque 250 ms depois da 6ª amostra (~2.050 ms): a amostra de ~5.100 ms (3.050 ms depois) já passaria pelo intervalo.
        while (canvasImage.samples < 6) await act(() => vi.advanceTimersByTimeAsync(10))
        await act(() => vi.advanceTimersByTimeAsync(250))
        tap(100, 200)
        await act(() => vi.advanceTimersByTimeAsync(3060))
        expect(canvasImage.samples).toBe(17)
        expect(answer).not.toBeNull()
        expect(focusModeCalls("manual")).toBe(1)
        await act(async () => answer!())
        await act(() => vi.advanceTimersByTimeAsync(300))
        expect(focusModeCalls("manual")).toBe(2)
    })

    it("durante a pinça o refoco espera; uma leitura zera a contagem", async () => {
        vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"], shouldAdvanceTime: true })
        capabilities = { focusMode: ["continuous", "manual"], focusDistance: { min: 0.2, max: 10 } }
        fakeCanvas()
        layoutPhone()
        renderScanner()
        await waitRunning()
        // Uma leitura (código que não vale como produto, e não abre painel) aos ~1,5 s recomeça a contagem.
        await act(() => vi.advanceTimersByTimeAsync(1300))
        frame.codes = ["X".repeat(41)]
        await act(() => vi.advanceTimersByTimeAsync(300))
        frame.codes = []
        await act(() => vi.advanceTimersByTimeAsync(1200))
        expect(focusModeCalls("manual")).toBe(0)
        // Dedos na tela (pinça sem soltar): passa dos 2 s borrada e nada de refoco.
        touch("pointerDown", 1, 100, 400)
        touch("pointerDown", 2, 200, 400)
        touch("pointerMove", 2, 220, 400)
        await act(() => vi.advanceTimersByTimeAsync(2500))
        expect(focusModeCalls("manual")).toBe(0)
        touch("pointerUp", 2, 220, 400)
        touch("pointerUp", 1, 100, 400)
        await act(() => vi.advanceTimersByTimeAsync(400))
        expect(focusModeCalls("manual")).toBe(1)
    })

    it("painel de diagnóstico: só com ?diagnostico=camera, sem receber toques, com foco, zoom e câmeras traseiras", async () => {
        capabilities = { zoom: { min: 1, max: 10, step: 0.1 }, focusMode: ["continuous", "manual"], focusDistance: { min: 0.2, max: 10 } }
        supported = { zoom: true }
        renderScanner()
        await waitRunning()
        expect(screen.queryByTestId("camera-diagnostics")).toBeNull()
        cleanup()

        window.history.replaceState(null, "", "/minha-despensa/escanear?diagnostico=camera")
        const enumerateDevices = vi.fn(async () => [
            { kind: "videoinput", label: "camera2 1, facing front", deviceId: "f" },
            { kind: "videoinput", label: "camera2 0, facing back", deviceId: "b0" },
            { kind: "videoinput", label: "camera2 2, facing back", deviceId: "b2" },
        ])
        Object.defineProperty(navigator, "mediaDevices", { configurable: true, value: { getUserMedia, getSupportedConstraints: () => supported, enumerateDevices } })
        renderScanner()
        await waitRunning()
        const panel = await screen.findByTestId("camera-diagnostics")
        // O happy-dom não faz hit-test: a classe no ponto de montagem é a prova possível; o toque real fica para o aparelho.
        expect(panel.className).toContain("pointer-events-none")
        await waitFor(() => expect(panel.textContent).toContain("traseiras (2): camera2 0, facing back | camera2 2, facing back"))
        expect(panel.textContent).toContain("modos: continuous, manual")
        expect(panel.textContent).toContain("foco mínimo usado: 0.20 m")
        expect(panel.textContent).toContain("zoom do sensor: — · faixa 1.00–10.00")
        expect(panel.textContent).toContain("zoom de abertura:")
    })
})
