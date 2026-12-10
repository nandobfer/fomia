/**
 * @vitest-environment happy-dom
 */
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from "vitest"
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { framerMotionMock } from "../helpers/framer-motion"
import { fakeApi, fakeApiState, resetFakeApi, withQuery } from "../helpers/despensa-api"

/**
 * Configuração do reconhecimento até a câmera da Despensa: o modelo de `GET /despensa/camera` chega ao motor pelos
 * atalhos do envio fechado, pelo envio expandido e pelo produto desconhecido do escaneador; só a Nota fiscal pede os
 * quatro cantos; desligado (`vision: null`), nenhum modelo é carregado.
 */

vi.mock("framer-motion", () => framerMotionMock())
vi.mock("@/lib/api", async (original) => ({ ...(await original<typeof import("@/lib/api")>()), api: fakeApi }))
const engine = vi.hoisted(() => ({ load: null as null | Mock<(model: string) => Promise<unknown>>, analyze: null as null | Mock<(bitmap: { close: () => void }, withQuad: boolean) => Promise<unknown>> }))
vi.mock("@/lib/camera-vision/engine", () => ({ loadVisionEngine: (model: string) => engine.load!(model) }))

const { SubmissionComposer } = await import("@/features/despensa/components/SubmissionComposer")
const { ScannedUnknownSheet } = await import("@/features/despensa/components/ScannedUnknownSheet")

function installCamera() {
    const getUserMedia = vi.fn(async () => {
        const track = { stop: vi.fn(), getCapabilities: () => ({}), getSettings: () => ({}), applyConstraints: vi.fn(async () => undefined) }
        const stream = new MediaStream()
        Object.defineProperty(stream, "getTracks", { value: () => [track] })
        Object.defineProperty(stream, "getVideoTracks", { value: () => [track] })
        return stream
    })
    Object.defineProperty(navigator, "mediaDevices", { configurable: true, value: { getUserMedia, enumerateDevices: async () => [], getSupportedConstraints: () => ({}) } })
    Object.defineProperty(navigator, "permissions", { configurable: true, value: { query: async () => ({ state: "prompt" }) } })
    Object.defineProperty(window, "isSecureContext", { configurable: true, value: true })
    Object.defineProperty(HTMLMediaElement.prototype, "readyState", { configurable: true, get: () => 4 })
    Object.defineProperty(HTMLMediaElement.prototype, "play", { configurable: true, value: vi.fn(async () => undefined) })
    Object.defineProperty(HTMLVideoElement.prototype, "videoWidth", { configurable: true, get: () => 1920 })
    Object.defineProperty(HTMLVideoElement.prototype, "videoHeight", { configurable: true, get: () => 1080 })
    Object.defineProperty(globalThis, "createImageBitmap", { configurable: true, value: vi.fn(async () => ({ close: vi.fn(), width: 320, height: 180 })) })
}

const dialogRunning = async (name: string) => {
    const dialog = await screen.findByRole("dialog", { name })
    await waitFor(() => expect((within(dialog).getByRole("button", { name: "Tirar foto" }) as HTMLButtonElement).disabled).toBe(false))
    return dialog
}
/** Quadros analisados pedindo (ou não) os quatro cantos. */
const quadRequests = () => engine.analyze!.mock.calls.map((call) => call[1] as boolean)
const openMenuCamera = async (label: "Nota fiscal" | "Embalagem") => {
    fireEvent.pointerDown(await screen.findByRole("button", { name: label }), { button: 0, ctrlKey: false, pointerType: "mouse" })
    fireEvent.click(await screen.findByRole("menuitem", { name: "Câmera" }))
}

describe("reconhecimento da câmera na Despensa", () => {
    beforeEach(() => {
        resetFakeApi()
        fakeApiState.cameraVision = { model: "magic-touch" }
        installCamera()
        engine.analyze = vi.fn(async (bitmap: { close: () => void }) => {
            bitmap.close()
            return { observation: { region: null, sharpness: 0, exposure: { mean: 120, clipped: 0 }, motion: null }, ms: 5 }
        })
        engine.load = vi.fn(async () => ({ delegate: "CPU", analyze: engine.analyze }))
    })
    afterEach(cleanup)

    it("atalho Nota fiscal do envio fechado: carrega o modelo configurado e pede os cantos", async () => {
        render(withQuery(<SubmissionComposer submission={null} available />))
        await waitFor(() => expect(fakeApiState.calls).toContainEqual({ method: "get", url: "/despensa/camera" }))
        await openMenuCamera("Nota fiscal")
        await dialogRunning("Nota fiscal: Câmera")
        await waitFor(() => expect(engine.analyze).toHaveBeenCalled())
        expect(engine.load).toHaveBeenCalledWith("magic-touch")
        expect(quadRequests().every(Boolean)).toBe(true)
    })

    it("atalho Embalagem do envio fechado: o mesmo modelo, sem pedir cantos", async () => {
        fakeApiState.cameraVision = { model: "interactive-segmentation" }
        render(withQuery(<SubmissionComposer submission={null} available />))
        await waitFor(() => expect(fakeApiState.calls).toContainEqual({ method: "get", url: "/despensa/camera" }))
        await openMenuCamera("Embalagem")
        await dialogRunning("Embalagens: Câmera")
        await waitFor(() => expect(engine.analyze).toHaveBeenCalled())
        expect(engine.load).toHaveBeenCalledWith("interactive-segmentation")
        expect(quadRequests().some(Boolean)).toBe(false)
    })

    it("envio expandido: Nota fiscal pede os cantos e Embalagens não", async () => {
        render(withQuery(<SubmissionComposer submission={null} available />))
        await waitFor(() => expect(fakeApiState.calls).toContainEqual({ method: "get", url: "/despensa/camera" }))
        fireEvent.focus(screen.getByLabelText("O que você comprou?"))
        const [nota, embalagens] = screen.getAllByRole("button", { name: "Câmera" })
        fireEvent.click(nota!)
        const notaDialog = await dialogRunning("Nota fiscal: Câmera")
        await waitFor(() => expect(engine.analyze).toHaveBeenCalled())
        expect(quadRequests().every(Boolean)).toBe(true)
        fireEvent.click(within(notaDialog).getByRole("button", { name: "Fechar câmera" }))
        await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())

        engine.analyze!.mockClear()
        fireEvent.click(embalagens!)
        await dialogRunning("Embalagens: Câmera")
        await waitFor(() => expect(engine.analyze).toHaveBeenCalled())
        expect(quadRequests().some(Boolean)).toBe(false)
        expect(engine.load).toHaveBeenCalledWith("magic-touch")
    })

    it("produto desconhecido do escaneador: Embalagem e Rótulo carregam o modelo, sem pedir cantos", async () => {
        render(withQuery(<ScannedUnknownSheet codigo="7891000100103" open submission={null} available stale={false} existing={[]} categories={[]} onClose={vi.fn()} onSwitch={vi.fn()} />))
        await waitFor(() => expect(fakeApiState.calls).toContainEqual({ method: "get", url: "/despensa/camera" }))
        const [embalagem, rotulo] = screen.getAllByRole("button", { name: "Câmera" })
        fireEvent.click(rotulo!)
        await dialogRunning("Rótulo: Câmera")
        await waitFor(() => expect(engine.analyze).toHaveBeenCalled())
        expect(engine.load).toHaveBeenCalledWith("magic-touch")
        expect(quadRequests().some(Boolean)).toBe(false)
        expect(embalagem).toBeTruthy()
    })

    it("reconhecimento desligado (vision: null): a câmera abre sem carregar modelo", async () => {
        fakeApiState.cameraVision = null
        render(withQuery(<SubmissionComposer submission={null} available />))
        await waitFor(() => expect(fakeApiState.calls).toContainEqual({ method: "get", url: "/despensa/camera" }))
        await openMenuCamera("Nota fiscal")
        await dialogRunning("Nota fiscal: Câmera")
        await new Promise((resolve) => setTimeout(resolve, 150))
        expect(engine.load).not.toHaveBeenCalled()
        expect(engine.analyze).not.toHaveBeenCalled()
    })
})
