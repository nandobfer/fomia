/**
 * @vitest-environment happy-dom
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { framerMotionMock } from "../helpers/framer-motion"

/**
 * Câmera própria do `PhotoPicker`: sempre na traseira e sem trocar de lente, em tela cheia (fechar no canto de cima),
 * com a foto no enquadramento da tela, mira, foco ao tocar e zoom por pinça; para com a aba oculta e cai no input
 * nativo sem `getUserMedia` ou com erro.
 */

vi.mock("framer-motion", () => framerMotionMock())

const { PhotoPicker } = await import("@/components/ui/photo-picker")
const { PhotoSourceMenu } = await import("@/features/despensa/components/PhotoSourceMenu")
const { PHOTO_JPEG_FALLBACK_QUALITY, PHOTO_JPEG_QUALITY } = await import("@/components/ui/camera-capture")

const MIME = ["image/jpeg", "image/png"]
type Facing = "environment" | "user"
interface FakeTrack {
    facing: Facing
    stop: ReturnType<typeof vi.fn>
    getCapabilities: () => Record<string, unknown>
    getSettings: () => Record<string, unknown>
    applyConstraints: ReturnType<typeof vi.fn>
}

let tracks: FakeTrack[] = []
/** O que o track da câmera aceita (`getCapabilities`) e o que o navegador conhece (`getSupportedConstraints`). */
let capabilities: Record<string, unknown> = {}
/** O que o track informa em `getSettings()`. */
let settings: Record<string, unknown> = {}
let supported: Record<string, boolean> = {}
/** Quando definido, segura a próxima abertura até o teste liberar. */
let hold: ((release: () => void) => void) | null = null
/** Lentes que o aparelho tem. */
let lenses: Facing[] = ["environment", "user"]
/** Com `ideal`, o navegador combina lente e resolução: aqui, qual lente ele escolheria (`null` = a pedida, se houver). */
let idealPick: Facing | null = null
const lensOf = (constraints: MediaStreamConstraints) => {
    const mode = (constraints.video as MediaTrackConstraints).facingMode as { exact?: Facing; ideal?: Facing }
    return mode.exact ? { kind: "exact" as const, facing: mode.exact } : { kind: "ideal" as const, facing: mode.ideal! }
}
const facingOf = (constraints: MediaStreamConstraints): Facing => lensOf(constraints).facing
const overconstrained = () => Object.assign(new Error("OverconstrainedError"), { name: "OverconstrainedError" })

const getUserMedia = vi.fn(async (constraints: MediaStreamConstraints) => {
    const lens = lensOf(constraints)
    let facing: Facing
    if (lens.kind === "exact") {
        if (!lenses.includes(lens.facing)) throw overconstrained()
        facing = lens.facing
    } else facing = idealPick ?? (lenses.includes(lens.facing) ? lens.facing : lenses[0]!)
    // Como no Chromium, o zoom do sensor só aparece nas capacidades quando a abertura pediu acesso a ele.
    const zoomGranted = (constraints.video as { zoom?: unknown }).zoom === true
    const { zoom, ...rest } = capabilities
    const exposed = zoomGranted && zoom ? { ...rest, zoom } : rest
    const track: FakeTrack = { facing, stop: vi.fn(), getCapabilities: () => exposed, getSettings: () => settings, applyConstraints: vi.fn(async () => undefined) }
    tracks.push(track)
    if (hold) {
        const wait = hold
        hold = null
        await new Promise<void>((resolve) => wait(resolve))
    }
    // O `srcObject` do happy-dom só aceita um `MediaStream` de verdade.
    const stream = new MediaStream()
    Object.defineProperty(stream, "getTracks", { value: () => [track] })
    Object.defineProperty(stream, "getVideoTracks", { value: () => [track] })
    Object.defineProperty(stream, "facing", { value: track.facing })
    return stream
})
const enumerateDevices = vi.fn(async () => [
    { kind: "videoinput", deviceId: "cam-0" },
    { kind: "videoinput", deviceId: "cam-1" },
])
const getSupportedConstraints = () => supported
const mediaDevices = () => ({ getUserMedia, enumerateDevices, getSupportedConstraints })
const activeTracks = () => tracks.filter((track) => track.stop.mock.calls.length === 0)
const requested = () => getUserMedia.mock.calls.map(([constraints]) => facingOf(constraints))
const video = () => screen.getByTestId("camera-capture-video") as HTMLVideoElement
const shownFacing = () => (video().srcObject as (MediaStream & { facing?: Facing }) | null)?.facing ?? null
const setVisibility = (state: "visible" | "hidden") => {
    Object.defineProperty(document, "visibilityState", { configurable: true, get: () => state })
    document.dispatchEvent(new Event("visibilitychange"))
}

let blobSizes: number[] = []
/** Chamado como `toBlob(callback, type, quality)`: o resto guarda o tipo e a qualidade. */
const toBlob = vi.fn((callback: BlobCallback, ...options: unknown[]) => {
    void options
    const size = blobSizes.shift() ?? 10
    callback(new Blob([new Uint8Array(size)], { type: "image/jpeg" }))
})
const drawImage = vi.fn()

function setup(maxBytes = 100) {
    const onAdd = vi.fn()
    const onReject = vi.fn()
    render(<PhotoPicker label="Embalagens" mimeTypes={MIME} maxBytes={maxBytes} photos={[]} onAdd={onAdd} onReject={onReject} onRemove={vi.fn()} />)
    const native = screen.getByTestId("photo-picker-camera") as HTMLInputElement
    const nativeClick = vi.spyOn(native, "click").mockImplementation(() => undefined)
    return { onAdd, onReject, native, nativeClick }
}
const openCamera = () => fireEvent.click(screen.getByRole("button", { name: /Câmera/ }))
const shutter = () => screen.getByRole("button", { name: "Tirar foto" }) as HTMLButtonElement
const waitRunning = () => waitFor(() => expect(shutter().disabled).toBe(false))
const preview = () => screen.getByTestId("camera-capture-preview")
/** A prévia medida na tela (o happy-dom não faz layout). */
const sizePreview = (width: number, height: number) =>
    vi.spyOn(preview(), "getBoundingClientRect").mockReturnValue({ x: 0, y: 0, left: 0, top: 0, right: width, bottom: height, width, height, toJSON: () => ({}) } as DOMRect)
const setVideoSize = (width: number, height: number) => {
    Object.defineProperty(HTMLVideoElement.prototype, "videoWidth", { configurable: true, get: () => width })
    Object.defineProperty(HTMLVideoElement.prototype, "videoHeight", { configurable: true, get: () => height })
}
const touch = (type: "pointerDown" | "pointerMove" | "pointerUp", pointerId: number, clientX: number, clientY: number, target: Element = preview()) =>
    fireEvent[type](target, { pointerId, clientX, clientY, pointerType: "touch", button: 0, isPrimary: pointerId === 1 })
const tap = (x: number, y: number, target?: Element) => {
    touch("pointerDown", 1, x, y, target)
    touch("pointerUp", 1, x, y, target)
}
/** Pinça com os dedos indo de 100 px para `100 × scale` px de distância. */
const pinch = (scale: number) => {
    touch("pointerDown", 1, 100, 400)
    touch("pointerDown", 2, 200, 400)
    touch("pointerMove", 2, 100 + 100 * scale, 400)
    touch("pointerUp", 2, 100 + 100 * scale, 400)
    touch("pointerUp", 1, 100, 400)
}

describe("Câmera própria do PhotoPicker", () => {
    beforeEach(() => {
        vi.clearAllMocks()
        tracks = []
        capabilities = {}
        settings = {}
        supported = {}
        hold = null
        blobSizes = []
        lenses = ["environment", "user"]
        idealPick = null
        Object.defineProperty(navigator, "mediaDevices", { configurable: true, value: mediaDevices() })
        // Sem decisão sobre a câmera ainda (o happy-dom responderia "granted").
        Object.defineProperty(navigator, "permissions", { configurable: true, value: { query: async () => ({ state: "prompt" }) } })
        Object.defineProperty(window, "isSecureContext", { configurable: true, value: true })
        Object.defineProperty(HTMLMediaElement.prototype, "readyState", { configurable: true, get: () => 4 })
        Object.defineProperty(HTMLMediaElement.prototype, "play", { configurable: true, value: vi.fn(async () => undefined) })
        setVideoSize(1920, 1080)
        Object.defineProperty(HTMLCanvasElement.prototype, "getContext", { configurable: true, value: () => ({ drawImage }) })
        Object.defineProperty(HTMLCanvasElement.prototype, "toBlob", { configurable: true, value: toBlob })
        setVisibility("visible")
    })
    afterEach(cleanup)

    it("o botão Câmera abre a câmera própria já na traseira, sem o input nativo", async () => {
        const { nativeClick } = setup()
        openCamera()
        expect(screen.getByRole("dialog", { name: "Embalagens: Câmera" })).toBeTruthy()
        await waitRunning()
        expect(getUserMedia).toHaveBeenCalledTimes(1)
        expect(getUserMedia).toHaveBeenCalledWith({ video: { facingMode: { exact: "environment" }, width: { ideal: 3840 }, height: { ideal: 2160 } }, audio: false })
        expect(shownFacing()).toBe("environment")
        expect(nativeClick).not.toHaveBeenCalled()
        // O foco inicial fica no diálogo (o disparo nasce desabilitado), sem anel.
        expect(document.activeElement).toBe(screen.getByTestId("camera-capture"))
        expect(screen.getByTestId("camera-capture").className).toContain("focus:outline-none")
    })

    it("não tem botão de trocar lente, nem com duas câmeras, e reabre na traseira", async () => {
        setup()
        openCamera()
        await waitRunning()
        await act(async () => undefined)
        expect(screen.queryByRole("button", { name: /Usar câmera (frontal|traseira)/ })).toBeNull()
        expect(enumerateDevices).not.toHaveBeenCalled()
        fireEvent.click(screen.getByRole("button", { name: "Fechar câmera" }))
        await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
        expect(activeTracks()).toEqual([])
        openCamera()
        await waitRunning()
        expect(requested()).toEqual(["environment", "environment"])
        expect(shownFacing()).toBe("environment")
    })

    it("tela cheia: a prévia cobre a tela e o fechar fica no canto de cima, com a área segura", async () => {
        setup()
        openCamera()
        await waitRunning()
        expect(video().className).toContain("object-cover")
        expect(video().className).not.toContain("object-contain")
        const close = screen.getByRole("button", { name: "Fechar câmera" })
        const bar = screen.getByTestId("camera-capture-close-bar")
        expect(bar.contains(close)).toBe(true)
        expect(bar.className).toContain("top-0")
        expect(bar.className).toContain("right-0")
        expect(bar.className).toContain("env(safe-area-inset-top)")
        expect(bar.className).toContain("env(safe-area-inset-right)")
        expect(bar.contains(shutter())).toBe(false)
        expect(preview().className).toContain("touch-none")
    })

    it("a mira fica no centro, não intercepta toques e o toque sobre ela chega à prévia", async () => {
        setup()
        openCamera()
        await waitRunning()
        sizePreview(390, 844)
        const reticle = screen.getByTestId("camera-reticle")
        expect(reticle.className).toContain("pointer-events-none")
        expect(reticle.className).toContain("left-1/2")
        expect(reticle.className).toContain("top-1/2")
        tap(195, 422, reticle)
        expect(screen.getByTestId("camera-focus-ring")).toBeTruthy()
    })

    it("Esc fecha e para a câmera", async () => {
        setup()
        openCamera()
        await waitRunning()
        fireEvent.keyDown(screen.getByTestId("camera-capture"), { key: "Escape" })
        await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
        expect(activeTracks()).toEqual([])
    })

    it("tirar foto entrega o JPEG do quadro exibido, fecha e para a câmera", async () => {
        const { onAdd } = setup()
        openCamera()
        await waitRunning()
        const shown = video()
        fireEvent.click(shutter())
        await waitFor(() => expect(onAdd).toHaveBeenCalledTimes(1))
        const [photo] = onAdd.mock.calls[0]![0] as File[]
        expect(photo!.type).toBe("image/jpeg")
        expect(photo!.name).toMatch(/^camera-\d+\.jpg$/)
        // Sem medida da prévia (happy-dom), o quadro inteiro.
        expect(drawImage).toHaveBeenCalledWith(shown, 0, 0, 1920, 1080, 0, 0, 1920, 1080)
        expect(toBlob.mock.calls.map((call) => call[2])).toEqual([PHOTO_JPEG_QUALITY])
        await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
        expect(activeTracks()).toEqual([])
    })

    it("foto grande demais é refeita com qualidade menor; se continuar grande, é recusada por tamanho", async () => {
        const first = setup(100)
        blobSizes = [500, 80]
        openCamera()
        await waitRunning()
        fireEvent.click(shutter())
        await waitFor(() => expect(first.onAdd).toHaveBeenCalledTimes(1))
        expect(toBlob.mock.calls.map((call) => call[2])).toEqual([PHOTO_JPEG_QUALITY, PHOTO_JPEG_FALLBACK_QUALITY])
        expect((first.onAdd.mock.calls[0]![0] as File[])[0]!.size).toBe(80)

        await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
        blobSizes = [500, 300]
        openCamera()
        await waitRunning()
        fireEvent.click(shutter())
        await waitFor(() => expect(first.onReject).toHaveBeenCalledTimes(1))
        expect(first.onReject.mock.calls[0]![1]).toBe("size")
        expect(first.onAdd).toHaveBeenCalledTimes(1)
    })

    it("sem getUserMedia ou fora de HTTPS, usa o input nativo com capture=environment", () => {
        Object.defineProperty(navigator, "mediaDevices", { configurable: true, value: undefined })
        const { native, nativeClick } = setup()
        openCamera()
        expect(nativeClick).toHaveBeenCalledTimes(1)
        expect(native.getAttribute("capture")).toBe("environment")
        expect(screen.queryByRole("dialog")).toBeNull()
        cleanup()

        Object.defineProperty(navigator, "mediaDevices", { configurable: true, value: mediaDevices() })
        Object.defineProperty(window, "isSecureContext", { configurable: true, value: false })
        const insecure = setup()
        openCamera()
        expect(insecure.nativeClick).toHaveBeenCalledTimes(1)
        expect(getUserMedia).not.toHaveBeenCalled()
    })

    it("permissão negada mostra o motivo e \"Usar câmera do aparelho\" abre o input nativo", async () => {
        getUserMedia.mockRejectedValueOnce(Object.assign(new Error("NotAllowedError"), { name: "NotAllowedError" }))
        const { nativeClick } = setup()
        openCamera()
        expect(await screen.findByText("Permita o acesso à câmera para tirar a foto.")).toBeTruthy()
        expect(shutter().disabled).toBe(true)
        fireEvent.click(screen.getByRole("button", { name: "Usar câmera do aparelho" }))
        expect(nativeClick).toHaveBeenCalledTimes(1)
        await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
    })

    it("a resposta atrasada de uma abertura já fechada é parada e não vai para o vídeo", async () => {
        setup()
        let releaseFirst: () => void = () => undefined
        hold = (release) => (releaseFirst = release)
        openCamera()
        await waitFor(() => expect(getUserMedia).toHaveBeenCalledTimes(1))
        fireEvent.click(screen.getByRole("button", { name: "Fechar câmera" }))
        await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
        openCamera()
        await waitRunning()
        const shown = video().srcObject
        await act(async () => releaseFirst())
        await waitFor(() => expect(tracks[0]!.stop).toHaveBeenCalled())
        expect(video().srcObject).toBe(shown)
        expect(activeTracks()).toEqual([tracks[1]])
    })

    it("com a aba oculta a câmera para e volta ao mostrar, na traseira", async () => {
        setup()
        openCamera()
        await waitRunning()
        act(() => setVisibility("hidden"))
        expect(activeTracks()).toEqual([])
        act(() => setVisibility("visible"))
        await waitRunning()
        expect(requested()).toEqual(["environment", "environment"])
        expect(activeTracks().map((track) => track.facing)).toEqual(["environment"])
    })

    it("a foto é o enquadramento da tela: recorte do cover em pixels nativos", async () => {
        setVideoSize(1080, 1920)
        const { onAdd } = setup()
        openCamera()
        await waitRunning()
        sizePreview(390, 844)
        const shown = video()
        fireEvent.click(shutter())
        await waitFor(() => expect(onAdd).toHaveBeenCalledTimes(1))
        // 390×844 sobre 1080×1920: a altura inteira e a faixa central de 1920·390/844 ≈ 887 px.
        expect(drawImage).toHaveBeenCalledWith(shown, 96, 0, 887, 1920, 0, 0, 887, 1920)
    })

    it("sem zoom do sensor, a pinça amplia a prévia, mostra o fator e a foto recorta o mesmo; duplo toque volta a 1×", async () => {
        setVideoSize(1080, 1920)
        const { onAdd } = setup()
        openCamera()
        await waitRunning()
        sizePreview(390, 844)
        pinch(2)
        expect(video().style.transform).toBe("scale(2)")
        expect(screen.getByTestId("camera-zoom-badge").textContent).toBe("2,0×")
        expect(tracks[0]!.applyConstraints).not.toHaveBeenCalled()
        expect(toBlob).not.toHaveBeenCalled()

        tap(50, 50)
        tap(52, 52)
        expect(video().style.transform).toBe("")
        expect(screen.getByTestId("camera-zoom-badge").textContent).toBe("1,0×")

        pinch(9)
        expect(video().style.transform).toBe("scale(4)")
        pinch(0.5)
        expect(video().style.transform).toBe("scale(2)")
        const shown = video()
        fireEvent.click(shutter())
        await waitFor(() => expect(onAdd).toHaveBeenCalledTimes(1))
        expect(drawImage).toHaveBeenCalledWith(shown, 318, 480, 444, 960, 0, 0, 444, 960)
    })

    it("com zoom do sensor, a abertura pede o zoom, a pinça o aplica no track e a foto recorta só o cover", async () => {
        setVideoSize(1080, 1920)
        capabilities = { zoom: { min: 1, max: 8, step: 0.1 } }
        supported = { zoom: true }
        const { onAdd } = setup()
        openCamera()
        await waitRunning()
        expect(getUserMedia).toHaveBeenCalledWith({ video: { facingMode: { exact: "environment" }, width: { ideal: 3840 }, height: { ideal: 2160 }, zoom: true }, audio: false })
        sizePreview(390, 844)
        pinch(2)
        await waitFor(() => expect(tracks[0]!.applyConstraints).toHaveBeenCalledWith({ advanced: [{ zoom: 2 }] }))
        expect(video().style.transform).toBe("")
        expect(screen.getByTestId("camera-zoom-badge").textContent).toBe("2,0×")
        const shown = video()
        fireEvent.click(shutter())
        await waitFor(() => expect(onAdd).toHaveBeenCalledTimes(1))
        expect(drawImage).toHaveBeenCalledWith(shown, 96, 0, 887, 1920, 0, 0, 887, 1920)
    })

    it("sem o pedido de zoom (navegador não conhece), o zoom do sensor não aparece e fica o digital", async () => {
        capabilities = { zoom: { min: 1, max: 8, step: 0.1 } }
        setup()
        openCamera()
        await waitRunning()
        expect((getUserMedia.mock.calls[0]![0].video as { zoom?: unknown }).zoom).toBeUndefined()
        sizePreview(390, 844)
        pinch(2)
        expect(video().style.transform).toBe("scale(2)")
        expect(tracks[0]!.applyConstraints).not.toHaveBeenCalled()
    })

    it("pedido de zoom recusado abre a mesma lente sem ele; permissão negada não tenta de novo", async () => {
        supported = { zoom: true }
        getUserMedia.mockRejectedValueOnce(new TypeError("zoom"))
        setup()
        openCamera()
        await waitRunning()
        expect(getUserMedia.mock.calls.map(([constraints]) => [lensOf(constraints).kind, (constraints.video as { zoom?: unknown }).zoom ?? null])).toEqual([
            ["exact", true],
            ["exact", null],
        ])
        cleanup()

        getUserMedia.mockClear()
        getUserMedia.mockRejectedValueOnce(Object.assign(new Error("NotAllowedError"), { name: "NotAllowedError" }))
        setup()
        openCamera()
        expect(await screen.findByText("Permita o acesso à câmera para tirar a foto.")).toBeTruthy()
        expect(getUserMedia).toHaveBeenCalledTimes(1)
    })

    it("se o sensor recusar o zoom, cai no zoom digital", async () => {
        capabilities = { zoom: { min: 1, max: 8, step: 0.1 } }
        supported = { zoom: true }
        setup()
        openCamera()
        await waitRunning()
        sizePreview(390, 844)
        tracks[0]!.applyConstraints.mockRejectedValueOnce(Object.assign(new Error("OverconstrainedError"), { name: "OverconstrainedError" }))
        pinch(2)
        await waitFor(() => expect(video().style.transform).toBe("scale(2)"))
    })

    it("recusa depois de um zoom do sensor aceito: o digital vale por cima dele, sem multiplicar", async () => {
        setVideoSize(1080, 1920)
        capabilities = { zoom: { min: 1, max: 8, step: 0.1 } }
        supported = { zoom: true }
        const { onAdd } = setup()
        openCamera()
        await waitRunning()
        sizePreview(390, 844)
        pinch(2)
        await waitFor(() => expect(tracks[0]!.applyConstraints).toHaveBeenCalledWith({ advanced: [{ zoom: 2 }] }))
        tracks[0]!.applyConstraints.mockRejectedValueOnce(Object.assign(new Error("OverconstrainedError"), { name: "OverconstrainedError" }))
        pinch(1.5)
        // O sensor ficou em 2×: os 3× pedidos são 1,5× digitais por cima.
        await waitFor(() => expect(video().style.transform).toBe("scale(1.5)"))
        expect(screen.getByTestId("camera-zoom-badge").textContent).toBe("3,0×")
        const shown = video()
        fireEvent.click(shutter())
        await waitFor(() => expect(onAdd).toHaveBeenCalledTimes(1))
        // Recorte de 1,5× sobre o cover (887×1920): 591×1280, centralizado.
        expect(drawImage).toHaveBeenCalledWith(shown, 244, 320, 591, 1280, 0, 0, 591, 1280)
    })

    it("a resposta atrasada do zoom de um track antigo não descarta a pinça do novo", async () => {
        capabilities = { zoom: { min: 1, max: 8, step: 0.1 } }
        supported = { zoom: true }
        setup()
        openCamera()
        await waitRunning()
        sizePreview(390, 844)
        let rejectOld: (error: Error) => void = () => undefined
        tracks[0]!.applyConstraints.mockImplementationOnce(() => new Promise((_, reject) => (rejectOld = reject)))
        pinch(2)
        await waitFor(() => expect(tracks[0]!.applyConstraints).toHaveBeenCalledTimes(1))
        act(() => setVisibility("hidden"))
        act(() => setVisibility("visible"))
        await waitRunning()
        sizePreview(390, 844)
        let finishNew: () => void = () => undefined
        tracks[1]!.applyConstraints.mockImplementationOnce(() => new Promise<void>((resolve) => (finishNew = resolve)))
        pinch(3)
        await waitFor(() => expect(tracks[1]!.applyConstraints).toHaveBeenCalledWith({ advanced: [{ zoom: 3 }] }))
        await act(async () => rejectOld(Object.assign(new Error("OverconstrainedError"), { name: "OverconstrainedError" })))
        // A recusa antiga não derruba o novo para o digital nem limpa a fila dele.
        expect(video().style.transform).toBe("")
        pinch(5 / 3)
        await act(async () => finishNew())
        await waitFor(() => expect(tracks[1]!.applyConstraints).toHaveBeenLastCalledWith({ advanced: [{ zoom: 5 }] }))
        expect(video().style.transform).toBe("")
    })

    it("tocar mostra o anel no ponto, foca ali com o contínuo (mesmo com single-shot) e volta à região central depois; não tira foto", async () => {
        setVideoSize(1080, 1920)
        capabilities = { focusMode: ["continuous", "single-shot"] }
        supported = { pointsOfInterest: true }
        setup()
        openCamera()
        await waitRunning()
        sizePreview(390, 844)
        vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] })
        try {
            tap(195, 211)
            const ring = screen.getByTestId("camera-focus-ring")
            expect(ring.style.left).toBe("159px")
            expect(ring.style.top).toBe("175px")
            const [constraints] = tracks[0]!.applyConstraints.mock.calls[0]! as [{ advanced: { focusMode: string; pointsOfInterest: { x: number; y: number }[] }[] }]
            expect(constraints.advanced[0]!.focusMode).toBe("continuous")
            // Fora do Android e do ChromeOS, o quadro exibido e o do sensor têm os mesmos eixos.
            expect(constraints.advanced[0]!.pointsOfInterest[0]!.x).toBeCloseTo(0.5)
            expect(constraints.advanced[0]!.pointsOfInterest[0]!.y).toBeCloseTo(0.25)
            expect(tracks[0]!.applyConstraints).toHaveBeenCalledTimes(1)
            vi.advanceTimersByTime(2999)
            expect(tracks[0]!.applyConstraints).toHaveBeenCalledTimes(1)
            vi.advanceTimersByTime(1)
            // A região tocada é substituída pelo centro (não basta reenviar só o modo).
            expect(tracks[0]!.applyConstraints).toHaveBeenLastCalledWith({ advanced: [{ focusMode: "continuous", pointsOfInterest: [{ x: 0.5, y: 0.5 }] }] })

            // Um novo toque antes do prazo reinicia a espera.
            tap(100, 700)
            vi.advanceTimersByTime(2000)
            tap(300, 100)
            vi.advanceTimersByTime(2000)
            expect(tracks[0]!.applyConstraints).toHaveBeenCalledTimes(4)
            vi.advanceTimersByTime(1000)
            expect(tracks[0]!.applyConstraints).toHaveBeenCalledTimes(5)
        } finally {
            vi.useRealTimers()
        }
        expect(toBlob).not.toHaveBeenCalled()
    })

    describe("foco ao tocar no Android", () => {
        const MANUAL = { advanced: [{ focusMode: "manual", focusDistance: 0.4 }] }
        /** Exibido (0,5; 0,25) → com a traseira assumida a 90°, (0,25; 0,5) nos eixos do sensor. */
        const AT_POINT = { advanced: [{ focusMode: "continuous", pointsOfInterest: [{ x: 0.25, y: 0.5 }] }] }
        const CENTER = { advanced: [{ focusMode: "continuous", pointsOfInterest: [{ x: 0.5, y: 0.5 }] }] }
        let userAgent: { mockRestore: () => void } | null = null
        const calls = () => tracks[0]!.applyConstraints.mock.calls.map(([constraints]) => constraints)

        beforeEach(() => {
            userAgent = vi.spyOn(navigator, "userAgent", "get").mockReturnValue("Mozilla/5.0 (Linux; Android 14; Pixel 8) Chrome/131")
            setVideoSize(1080, 1920)
            capabilities = { focusMode: ["continuous", "manual", "single-shot"], focusDistance: { min: 0.1, max: 10 } }
            settings = { focusDistance: 0.4 }
            supported = { pointsOfInterest: true }
        })
        afterEach(() => {
            vi.useRealTimers()
            userAgent?.mockRestore()
        })

        const openFocused = async () => {
            setup()
            openCamera()
            await waitRunning()
            sizePreview(390, 844)
            vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] })
        }

        it("reinicia a busca: manual na distância atual, depois o contínuo no ponto girado e, 3 s depois, o centro", async () => {
            await openFocused()
            tap(195, 211)
            expect(screen.getByTestId("camera-focus-ring")).toBeTruthy()
            // Reenviar só o contínuo não refoca no Android: a primeira chamada tem que trocar o modo.
            expect(calls()).toEqual([MANUAL])
            vi.advanceTimersByTime(149)
            expect(calls()).toEqual([MANUAL])
            vi.advanceTimersByTime(1)
            expect(calls()).toEqual([MANUAL, AT_POINT])
            vi.advanceTimersByTime(2999)
            expect(calls()).toHaveLength(2)
            vi.advanceTimersByTime(1)
            expect(calls()).toEqual([MANUAL, AT_POINT, CENTER])
            expect(toBlob).not.toHaveBeenCalled()
        })

        it("sem manual (ou sem a faixa de distância), só o contínuo no ponto girado", async () => {
            capabilities = { focusMode: ["continuous"] }
            await openFocused()
            tap(195, 211)
            expect(calls()).toEqual([AT_POINT])
        })

        it("um toque novo durante o manual cancela o contínuo pendente: uma única sequência no fim", async () => {
            await openFocused()
            tap(100, 700)
            vi.advanceTimersByTime(100)
            // Longe do primeiro, para não virar duplo toque.
            tap(195, 211)
            vi.advanceTimersByTime(150)
            expect(calls()).toEqual([MANUAL, MANUAL, AT_POINT])
            vi.advanceTimersByTime(3000)
            expect(calls()).toEqual([MANUAL, MANUAL, AT_POINT, CENTER])
        })

        it("uma pinça durante o manual aplica o contínuo na hora (o foco não fica travado)", async () => {
            await openFocused()
            tap(195, 211)
            pinch(2)
            expect(calls()).toEqual([MANUAL, AT_POINT])
            vi.advanceTimersByTime(150)
            expect(calls()).toEqual([MANUAL, AT_POINT])
        })

        it("manual aceito e a volta com o ponto recusada: cai no contínuo sem ponto, sem a volta ao centro", async () => {
            await openFocused()
            const refused = () => Object.assign(new Error("OverconstrainedError"), { name: "OverconstrainedError" })
            tracks[0]!.applyConstraints.mockResolvedValueOnce(undefined).mockRejectedValueOnce(refused())
            tap(195, 211)
            await act(() => vi.advanceTimersByTimeAsync(150))
            expect(calls()).toEqual([MANUAL, AT_POINT, { advanced: [{ focusMode: "continuous" }] }])
            await act(() => vi.advanceTimersByTimeAsync(5000))
            expect(calls()).toHaveLength(3)
        })

        it("se o contínuo também for recusado depois do manual, tenta de novo em seguida (a lente não fica no manual)", async () => {
            await openFocused()
            const refused = () => Object.assign(new Error("OverconstrainedError"), { name: "OverconstrainedError" })
            tracks[0]!.applyConstraints.mockResolvedValueOnce(undefined).mockRejectedValueOnce(refused()).mockRejectedValueOnce(refused())
            tap(195, 211)
            await act(() => vi.advanceTimersByTimeAsync(150))
            const CONTINUOUS = { advanced: [{ focusMode: "continuous" }] }
            expect(calls()).toEqual([MANUAL, AT_POINT, CONTINUOUS])
            await act(() => vi.advanceTimersByTimeAsync(150))
            expect(calls()).toEqual([MANUAL, AT_POINT, CONTINUOUS, CONTINUOUS])
        })

        it("sem foco por ponto, o contínuo recusado duas vezes depois do manual continua sendo tentado até ser aceito", async () => {
            supported = {}
            await openFocused()
            const refused = () => Object.assign(new Error("OverconstrainedError"), { name: "OverconstrainedError" })
            tracks[0]!.applyConstraints.mockResolvedValueOnce(undefined).mockRejectedValueOnce(refused()).mockRejectedValueOnce(refused())
            tap(195, 211)
            const CONTINUOUS = { advanced: [{ focusMode: "continuous" }] }
            await act(() => vi.advanceTimersByTimeAsync(150))
            expect(calls()).toEqual([MANUAL, CONTINUOUS])
            await act(() => vi.advanceTimersByTimeAsync(150))
            expect(calls()).toEqual([MANUAL, CONTINUOUS, CONTINUOUS])
            // A terceira tentativa (300 ms depois) é aceita: a lente sai do manual e as tentativas param.
            await act(() => vi.advanceTimersByTimeAsync(300))
            expect(calls()).toEqual([MANUAL, CONTINUOUS, CONTINUOUS, CONTINUOUS])
            await act(() => vi.advanceTimersByTimeAsync(10000))
            expect(calls()).toHaveLength(4)
        })

        /** O track passa a informar o modo efetivo; cada `true` em `ignored` resolve a chamada daquela vez sem aplicar nada. */
        const reportMode = (ignored: boolean[]) => {
            settings = { ...settings, focusMode: "continuous" }
            tracks[0]!.applyConstraints.mockImplementation(async (constraints: { advanced: { focusMode?: string }[] }) => {
                if (ignored.shift()) return
                const mode = constraints.advanced[0]?.focusMode
                if (mode) settings = { ...settings, focusMode: mode }
            })
        }
        const CONTINUOUS = { advanced: [{ focusMode: "continuous" }] }

        it("volta com o ponto resolvida mas ignorada (modo ainda manual): cai no contínuo sem ponto e para quando ele vale", async () => {
            await openFocused()
            reportMode([false, true])
            tap(195, 211)
            await act(() => vi.advanceTimersByTimeAsync(150))
            expect(calls()).toEqual([MANUAL, AT_POINT, CONTINUOUS])
            expect(settings.focusMode).toBe("continuous")
            await act(() => vi.advanceTimersByTimeAsync(10000))
            // Sem a volta ao centro (a região tocada não valeu) e sem novas tentativas.
            expect(calls()).toHaveLength(3)
        })

        it("contínuo resolvido mas ignorado depois do manual: tenta de novo até o modo efetivo ser o contínuo", async () => {
            await openFocused()
            reportMode([false, true, true])
            tap(195, 211)
            await act(() => vi.advanceTimersByTimeAsync(150))
            expect(calls()).toEqual([MANUAL, AT_POINT, CONTINUOUS])
            expect(settings.focusMode).toBe("manual")
            await act(() => vi.advanceTimersByTimeAsync(150))
            expect(calls()).toEqual([MANUAL, AT_POINT, CONTINUOUS, CONTINUOUS])
            expect(settings.focusMode).toBe("continuous")
            await act(() => vi.advanceTimersByTimeAsync(10000))
            expect(calls()).toHaveLength(4)
        })

        it("fechar no meio não deixa chamada pendente", async () => {
            await openFocused()
            tap(195, 211)
            cleanup()
            vi.advanceTimersByTime(5000)
            expect(calls()).toEqual([MANUAL])
        })
    })

    it("as barras dos botões não recebem toques fora dos botões", async () => {
        setup()
        openCamera()
        await waitRunning()
        for (const [bar, button] of [
            [screen.getByTestId("camera-capture-shutter-bar"), shutter()],
            [screen.getByTestId("camera-capture-close-bar"), screen.getByRole("button", { name: "Fechar câmera" })],
        ] as const) {
            expect(bar.className).toContain("pointer-events-none")
            expect(button.className).toContain("pointer-events-auto")
        }
    })

    it("PTZ bloqueado com a câmera comum concedida: abre a mesma lente sem zoom; câmera negada de verdade não tenta de novo", async () => {
        supported = { zoom: true }
        const notAllowed = () => Object.assign(new Error("NotAllowedError"), { name: "NotAllowedError" })
        let cameraState = "granted"
        const query = vi.fn(async () => ({ state: cameraState }))
        Object.defineProperty(navigator, "permissions", { configurable: true, value: { query } })
        try {
            getUserMedia.mockRejectedValueOnce(notAllowed())
            setup()
            openCamera()
            await waitRunning()
            expect(query).toHaveBeenCalledWith({ name: "camera" })
            expect(getUserMedia.mock.calls.map(([constraints]) => [lensOf(constraints).kind, (constraints.video as { zoom?: unknown }).zoom ?? null])).toEqual([
                ["exact", true],
                ["exact", null],
            ])
            cleanup()

            for (const state of ["denied", "prompt"]) {
                cameraState = state
                getUserMedia.mockClear()
                getUserMedia.mockRejectedValueOnce(notAllowed())
                setup()
                openCamera()
                expect(await screen.findByText("Permita o acesso à câmera para tirar a foto.")).toBeTruthy()
                expect(getUserMedia).toHaveBeenCalledTimes(1)
                cleanup()
            }
        } finally {
            Object.defineProperty(navigator, "permissions", { configurable: true, value: { query: async () => ({ state: "prompt" }) } })
        }
    })

    it("depois de uma recusa temporária do sensor, o duplo toque devolve o sensor a 1× e a pinça volta a usar o sensor", async () => {
        capabilities = { zoom: { min: 1, max: 8, step: 0.1 } }
        supported = { zoom: true }
        setup()
        openCamera()
        await waitRunning()
        sizePreview(390, 844)
        pinch(2)
        await waitFor(() => expect(tracks[0]!.applyConstraints).toHaveBeenCalledWith({ advanced: [{ zoom: 2 }] }))
        tracks[0]!.applyConstraints.mockRejectedValueOnce(Object.assign(new Error("OverconstrainedError"), { name: "OverconstrainedError" }))
        pinch(1.5)
        await waitFor(() => expect(video().style.transform).toBe("scale(1.5)"))
        tap(50, 50)
        tap(52, 52)
        await waitFor(() => expect(tracks[0]!.applyConstraints).toHaveBeenLastCalledWith({ advanced: [{ zoom: 1 }] }))
        await waitFor(() => expect(screen.getByTestId("camera-zoom-badge").textContent).toBe("1,0×"))
        expect(video().style.transform).toBe("")
        pinch(2)
        await waitFor(() => expect(tracks[0]!.applyConstraints).toHaveBeenLastCalledWith({ advanced: [{ zoom: 2 }] }))
        expect(video().style.transform).toBe("")
    })

    it("dois duplos toques antes da confirmação reaproveitam a mesma volta a 1× e não reenfileiram a base antiga nem a pinça entre eles", async () => {
        capabilities = { zoom: { min: 1, max: 8, step: 0.1 } }
        supported = { zoom: true }
        setup()
        openCamera()
        await waitRunning()
        sizePreview(390, 844)
        pinch(2)
        await waitFor(() => expect(tracks[0]!.applyConstraints).toHaveBeenCalledWith({ advanced: [{ zoom: 2 }] }))
        tracks[0]!.applyConstraints.mockRejectedValueOnce(Object.assign(new Error("OverconstrainedError"), { name: "OverconstrainedError" }))
        pinch(1.5)
        await waitFor(() => expect(video().style.transform).toBe("scale(1.5)"))
        let confirmOne: () => void = () => undefined
        tracks[0]!.applyConstraints.mockImplementationOnce(() => new Promise<void>((resolve) => (confirmOne = resolve)))
        // O segundo pedido (se saísse) seria recusado.
        tracks[0]!.applyConstraints.mockRejectedValueOnce(Object.assign(new Error("OverconstrainedError"), { name: "OverconstrainedError" }))
        const before = tracks[0]!.applyConstraints.mock.calls.length
        tap(50, 50)
        tap(52, 52)
        // Pinça até 4× (digital, por cima da base de 2×) e outro duplo toque, tudo antes da confirmação.
        pinch(2)
        expect(video().style.transform).toBe("scale(2)")
        tap(50, 50)
        tap(52, 52)
        await act(async () => undefined)
        expect(tracks[0]!.applyConstraints.mock.calls.slice(before)).toEqual([[{ advanced: [{ zoom: 1 }] }]])
        await act(async () => confirmOne())
        await act(async () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve())))
        // Nem a base antiga (2×) nem a pinça descartada (4×) são reenfileiradas: o sensor fica em 1×.
        expect(tracks[0]!.applyConstraints.mock.calls.slice(before)).toEqual([[{ advanced: [{ zoom: 1 }] }]])
        expect(video().style.transform).toBe("")
        expect(screen.getByTestId("camera-zoom-badge").textContent).toBe("1,0×")
    })

    it("pinça feita enquanto o sensor ainda confirma a volta a 1× não é apagada pela confirmação", async () => {
        capabilities = { zoom: { min: 1, max: 8, step: 0.1 } }
        supported = { zoom: true }
        setup()
        openCamera()
        await waitRunning()
        sizePreview(390, 844)
        pinch(2)
        await waitFor(() => expect(tracks[0]!.applyConstraints).toHaveBeenCalledWith({ advanced: [{ zoom: 2 }] }))
        tracks[0]!.applyConstraints.mockRejectedValueOnce(Object.assign(new Error("OverconstrainedError"), { name: "OverconstrainedError" }))
        pinch(1.5)
        await waitFor(() => expect(video().style.transform).toBe("scale(1.5)"))
        let confirmOne: () => void = () => undefined
        tracks[0]!.applyConstraints.mockImplementationOnce(() => new Promise<void>((resolve) => (confirmOne = resolve)))
        tap(50, 50)
        tap(52, 52)
        await waitFor(() => expect(tracks[0]!.applyConstraints).toHaveBeenLastCalledWith({ advanced: [{ zoom: 1 }] }))
        // Antes da confirmação: a pinça ainda é digital, por cima da base de 2× (2× → 4×).
        pinch(2)
        expect(video().style.transform).toBe("scale(2)")
        await act(async () => confirmOne())
        // A confirmação mantém os 4× da pinça e os leva ao sensor.
        await waitFor(() => expect(tracks[0]!.applyConstraints).toHaveBeenLastCalledWith({ advanced: [{ zoom: 4 }] }))
        expect(video().style.transform).toBe("")
        expect(screen.getByTestId("camera-zoom-badge").textContent).toBe("4,0×")
    })

    it("sem foco por ponto, o anel aparece igual e só pede um novo ciclo do contínuo; sem nada, não chama o track", async () => {
        capabilities = { focusMode: ["continuous"] }
        setup()
        openCamera()
        await waitRunning()
        sizePreview(390, 844)
        tap(100, 100)
        expect(screen.getByTestId("camera-focus-ring")).toBeTruthy()
        expect(tracks[0]!.applyConstraints).toHaveBeenCalledWith({ advanced: [{ focusMode: "continuous" }] })
        cleanup()

        capabilities = {}
        setup()
        openCamera()
        await waitRunning()
        sizePreview(390, 844)
        tap(100, 100)
        expect(screen.getByTestId("camera-focus-ring")).toBeTruthy()
        expect(tracks.at(-1)!.applyConstraints).not.toHaveBeenCalled()
        expect(toBlob).not.toHaveBeenCalled()
    })

    it("o item Câmera do menu do envio fechado abre a câmera própria", async () => {
        render(<PhotoSourceMenu label="Nota fiscal" section="Nota fiscal" icon={null} onAdd={vi.fn()} onReject={vi.fn()} />)
        fireEvent.pointerDown(screen.getByRole("button", { name: "Nota fiscal" }), { button: 0, ctrlKey: false, pointerType: "mouse" })
        fireEvent.click(await screen.findByRole("menuitem", { name: "Câmera" }))
        expect(await screen.findByRole("dialog", { name: "Nota fiscal: Câmera" })).toBeTruthy()
        await waitRunning()
        expect(requested()).toEqual(["environment"])
    })

    it("exige a traseira mesmo quando o navegador, só pela preferência, escolheria a frontal", async () => {
        idealPick = "user"
        setup()
        openCamera()
        await waitRunning()
        expect(getUserMedia.mock.calls.map(([constraints]) => lensOf(constraints))).toEqual([{ kind: "exact", facing: "environment" }])
        expect(shownFacing()).toBe("environment")
    })

    it("sem traseira, relaxa a lente e mostra a câmera disponível; permissão negada não tenta de novo", async () => {
        lenses = ["user"]
        setup()
        openCamera()
        await waitRunning()
        expect(getUserMedia.mock.calls.map(([constraints]) => lensOf(constraints))).toEqual([
            { kind: "exact", facing: "environment" },
            { kind: "ideal", facing: "environment" },
        ])
        expect(shownFacing()).toBe("user")
        cleanup()

        getUserMedia.mockClear()
        getUserMedia.mockRejectedValueOnce(Object.assign(new Error("NotAllowedError"), { name: "NotAllowedError" }))
        setup()
        openCamera()
        expect(await screen.findByText("Permita o acesso à câmera para tirar a foto.")).toBeTruthy()
        expect(getUserMedia).toHaveBeenCalledTimes(1)
    })

    it("fechar enquanto a lente exigida é avaliada não faz a segunda tentativa", async () => {
        let rejectExact: (error: Error) => void = () => undefined
        getUserMedia.mockImplementationOnce(() => new Promise<MediaStream>((_, reject) => (rejectExact = reject)))
        setup()
        openCamera()
        await waitFor(() => expect(getUserMedia).toHaveBeenCalledTimes(1))
        fireEvent.click(screen.getByRole("button", { name: "Fechar câmera" }))
        await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
        await act(async () => rejectExact(overconstrained()))
        expect(getUserMedia).toHaveBeenCalledTimes(1)
        expect(tracks).toEqual([])
    })

    it("a foto ainda codificando ao fechar não é enviada nem fecha a nova abertura", async () => {
        const { onAdd } = setup()
        let finishOld: () => void = () => undefined
        toBlob.mockImplementationOnce((callback: BlobCallback) => {
            finishOld = () => callback(new Blob([new Uint8Array(10)], { type: "image/jpeg" }))
        })
        openCamera()
        await waitRunning()
        fireEvent.click(shutter())
        await waitFor(() => expect(toBlob).toHaveBeenCalledTimes(1))
        fireEvent.click(screen.getByRole("button", { name: "Fechar câmera" }))
        await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
        openCamera()
        await waitRunning()
        await act(async () => finishOld())
        expect(onAdd).not.toHaveBeenCalled()
        expect(screen.getByRole("dialog", { name: "Embalagens: Câmera" })).toBeTruthy()
        expect(activeTracks().map((track) => track.facing)).toEqual(["environment"])
    })

    it("fechar devolve o foco ao botão Câmera", async () => {
        setup()
        const button = screen.getByRole("button", { name: /Câmera/ })
        button.focus()
        fireEvent.click(button)
        await waitRunning()
        fireEvent.keyDown(screen.getByTestId("camera-capture"), { key: "Escape" })
        await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
        expect(document.activeElement).toBe(button)
    })

    it("pelo menu do atalho, fechar devolve o foco ao botão que abriu o menu", async () => {
        render(<PhotoSourceMenu label="Nota fiscal" section="Nota fiscal" icon={null} onAdd={vi.fn()} onReject={vi.fn()} />)
        const trigger = screen.getByRole("button", { name: "Nota fiscal" })
        fireEvent.pointerDown(trigger, { button: 0, ctrlKey: false, pointerType: "mouse" })
        fireEvent.click(await screen.findByRole("menuitem", { name: "Câmera" }))
        await screen.findByRole("dialog", { name: "Nota fiscal: Câmera" })
        await waitRunning()
        fireEvent.click(screen.getByRole("button", { name: "Fechar câmera" }))
        await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
        expect(document.activeElement).toBe(trigger)
    })

    it("prévia que não reproduz: avisa, não habilita o disparo e oferece tentar de novo ou a câmera do aparelho", async () => {
        const play = HTMLMediaElement.prototype.play as unknown as ReturnType<typeof vi.fn>
        play.mockRejectedValueOnce(Object.assign(new Error("NotAllowedError"), { name: "NotAllowedError" }))
        const { nativeClick } = setup()
        openCamera()
        expect(await screen.findByText("Não foi possível mostrar a imagem da câmera.")).toBeTruthy()
        expect(shutter().disabled).toBe(true)
        expect(activeTracks()).toEqual([])
        fireEvent.click(screen.getByRole("button", { name: "Tentar novamente" }))
        await waitRunning()
        expect(screen.queryByText("Não foi possível mostrar a imagem da câmera.")).toBeNull()
        expect(getUserMedia).toHaveBeenCalledTimes(2)
        expect(nativeClick).not.toHaveBeenCalled()
        cleanup()

        play.mockRejectedValueOnce(new Error("bloqueado"))
        const second = setup()
        openCamera()
        fireEvent.click(await screen.findByRole("button", { name: "Usar câmera do aparelho" }))
        expect(second.nativeClick).toHaveBeenCalledTimes(1)
    })

    it("o disparo só habilita quando a prévia tem um quadro", async () => {
        let ready = 0
        Object.defineProperty(HTMLMediaElement.prototype, "readyState", { configurable: true, get: () => ready })
        setup()
        openCamera()
        await waitFor(() => expect(video().srcObject).toBeTruthy())
        await act(async () => undefined)
        expect(shutter().disabled).toBe(true)
        ready = 4
        act(() => {
            video().dispatchEvent(new Event("loadeddata"))
        })
        await waitRunning()
    })

    it("fechando (saída animada), a camada não intercepta o primeiro toque na tela de origem", async () => {
        const style = document.createElement("style")
        style.textContent = `[data-state="closed"][class*="animate-out"] { animation-name: exit; animation-duration: 1s; }`
        document.head.appendChild(style)
        try {
            setup()
            const gallery = screen.getByTestId("photo-picker-gallery") as HTMLInputElement
            const galleryClick = vi.spyOn(gallery, "click").mockImplementation(() => undefined)
            openCamera()
            await waitRunning()
            const dialog = screen.getByTestId("camera-capture")
            fireEvent.click(screen.getByRole("button", { name: "Fechar câmera" }))
            await waitFor(() => expect(dialog.getAttribute("data-state")).toBe("closed"))
            const overlay = document.querySelector("[data-state='closed'].fixed.inset-0:not([data-testid])") as HTMLElement
            expect(dialog.isConnected).toBe(true)
            expect(overlay.style.pointerEvents).toBe("none")
            expect(dialog.style.pointerEvents).toBe("none")
            expect(document.body.style.pointerEvents).not.toBe("none")
            // Os botões da câmera não reabilitam toques enquanto a saída anima.
            for (const button of dialog.querySelectorAll("button")) expect(button.className).not.toContain("pointer-events-auto")
            fireEvent.click(screen.getByRole("button", { name: "Galeria", hidden: true }))
            expect(galleryClick).toHaveBeenCalledTimes(1)
            expect(activeTracks()).toEqual([])
        } finally {
            style.remove()
        }
    })
})
