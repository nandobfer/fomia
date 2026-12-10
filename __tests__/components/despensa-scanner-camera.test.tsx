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
const { SCANNER_DISTANCE_HINT, SCANNER_INSTRUCTION } = await import("@/features/despensa/components/ScannerOverlay")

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
    })
    afterEach(() => {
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

    it("sem zoom do sensor: a prévia abre em scale(2), a pinça amplia e o duplo toque volta a 2×", async () => {
        renderScanner()
        await waitRunning()
        expect(video().style.transform).toBe("scale(2)")
        sizePreview(390, 844)
        pinch(1.5)
        await waitFor(() => expect(video().style.transform).toBe("scale(3)"))
        expect(screen.getByTestId("camera-zoom-badge").textContent).toBe("3,0×")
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
})
