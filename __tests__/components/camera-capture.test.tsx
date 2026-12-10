/**
 * @vitest-environment happy-dom
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { framerMotionMock } from "../helpers/framer-motion"

/**
 * Câmera própria do `PhotoPicker`: sempre abre na traseira (também depois de fechar com a frontal), alterna parando a
 * lente anterior, descarta a resposta atrasada, tira a foto do quadro exibido, para com a aba oculta e cai no input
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
}

let tracks: FakeTrack[] = []
let videoInputs = 2
/** Quando definido, segura a próxima abertura até o teste liberar. */
let hold: ((release: () => void) => void) | null = null
const facingOf = (constraints: MediaStreamConstraints): Facing => ((constraints.video as MediaTrackConstraints).facingMode as { ideal: Facing }).ideal

const getUserMedia = vi.fn(async (constraints: MediaStreamConstraints) => {
    const track: FakeTrack = { facing: facingOf(constraints), stop: vi.fn() }
    tracks.push(track)
    if (hold) {
        const wait = hold
        hold = null
        await new Promise<void>((resolve) => wait(resolve))
    }
    // O `srcObject` do happy-dom só aceita um `MediaStream` de verdade.
    const stream = new MediaStream()
    Object.defineProperty(stream, "getTracks", { value: () => [track] })
    Object.defineProperty(stream, "facing", { value: track.facing })
    return stream
})
const enumerateDevices = vi.fn(async () => Array.from({ length: videoInputs }, (_, index) => ({ kind: "videoinput", deviceId: `cam-${index}` })))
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

describe("Câmera própria do PhotoPicker", () => {
    beforeEach(() => {
        vi.clearAllMocks()
        tracks = []
        videoInputs = 2
        hold = null
        blobSizes = []
        Object.defineProperty(navigator, "mediaDevices", { configurable: true, value: { getUserMedia, enumerateDevices } })
        Object.defineProperty(window, "isSecureContext", { configurable: true, value: true })
        Object.defineProperty(HTMLMediaElement.prototype, "readyState", { configurable: true, get: () => 4 })
        Object.defineProperty(HTMLMediaElement.prototype, "play", { configurable: true, value: vi.fn(async () => undefined) })
        Object.defineProperty(HTMLVideoElement.prototype, "videoWidth", { configurable: true, get: () => 1920 })
        Object.defineProperty(HTMLVideoElement.prototype, "videoHeight", { configurable: true, get: () => 1080 })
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
        expect(getUserMedia).toHaveBeenCalledWith({ video: { facingMode: { ideal: "environment" }, width: { ideal: 3840 }, height: { ideal: 2160 } }, audio: false })
        expect(shownFacing()).toBe("environment")
        expect(nativeClick).not.toHaveBeenCalled()
        // O foco inicial fica no diálogo (o disparo nasce desabilitado), sem anel.
        expect(document.activeElement).toBe(screen.getByTestId("camera-capture"))
        expect(screen.getByTestId("camera-capture").className).toContain("focus:outline-none")
    })

    it("alterna para a frontal parando a traseira antes, e volta", async () => {
        setup()
        openCamera()
        await waitRunning()
        fireEvent.click(await screen.findByRole("button", { name: "Usar câmera frontal" }))
        expect(tracks[0]!.stop).toHaveBeenCalled()
        await waitFor(() => expect(shownFacing()).toBe("user"))
        fireEvent.click(await screen.findByRole("button", { name: "Usar câmera traseira" }))
        await waitFor(() => expect(shownFacing()).toBe("environment"))
        expect(requested()).toEqual(["environment", "user", "environment"])
        expect(activeTracks().map((track) => track.facing)).toEqual(["environment"])
    })

    it("fechar com a frontal e reabrir começa de novo na traseira", async () => {
        setup()
        openCamera()
        await waitRunning()
        fireEvent.click(await screen.findByRole("button", { name: "Usar câmera frontal" }))
        await waitFor(() => expect(shownFacing()).toBe("user"))
        fireEvent.click(screen.getByRole("button", { name: "Fechar câmera" }))
        await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
        expect(activeTracks()).toEqual([])
        getUserMedia.mockClear()
        openCamera()
        await waitRunning()
        expect(requested()).toEqual(["environment"])
        expect(shownFacing()).toBe("environment")
        expect(screen.getByRole("button", { name: "Usar câmera frontal" })).toBeTruthy()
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
        expect(drawImage).toHaveBeenCalledWith(shown, 0, 0, 1920, 1080)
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

        Object.defineProperty(navigator, "mediaDevices", { configurable: true, value: { getUserMedia, enumerateDevices } })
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

    it("com uma câmera só, o botão de alternar não aparece", async () => {
        videoInputs = 1
        setup()
        openCamera()
        await waitRunning()
        await waitFor(() => expect(enumerateDevices).toHaveBeenCalled())
        expect(screen.queryByRole("button", { name: /Usar câmera (frontal|traseira)/ })).toBeNull()
    })

    it("a resposta atrasada da lente anterior é parada e não vai para o vídeo", async () => {
        setup()
        openCamera()
        await waitRunning()
        let releaseUser: () => void = () => undefined
        hold = (release) => (releaseUser = release)
        fireEvent.click(screen.getByRole("button", { name: "Usar câmera frontal" }))
        await waitFor(() => expect(requested()).toEqual(["environment", "user"]))
        // A frontal ainda não respondeu e a pessoa já voltou para a traseira.
        fireEvent.click(screen.getByRole("button", { name: "Usar câmera traseira" }))
        await waitFor(() => expect(requested()).toEqual(["environment", "user", "environment"]))
        await waitFor(() => expect(shownFacing()).toBe("environment"))
        await act(async () => releaseUser())
        await waitFor(() => expect(tracks[1]!.stop).toHaveBeenCalled())
        expect(shownFacing()).toBe("environment")
        expect(activeTracks().map((track) => track.facing)).toEqual(["environment"])
    })

    it("com a aba oculta a câmera para e volta ao mostrar, na mesma lente", async () => {
        setup()
        openCamera()
        await waitRunning()
        fireEvent.click(screen.getByRole("button", { name: "Usar câmera frontal" }))
        await waitFor(() => expect(shownFacing()).toBe("user"))
        act(() => setVisibility("hidden"))
        expect(activeTracks()).toEqual([])
        act(() => setVisibility("visible"))
        await waitRunning()
        expect(requested()).toEqual(["environment", "user", "user"])
        expect(activeTracks().map((track) => track.facing)).toEqual(["user"])
    })

    it("o item Câmera do menu do envio fechado abre a câmera própria", async () => {
        render(<PhotoSourceMenu label="Nota fiscal" section="Nota fiscal" icon={null} onAdd={vi.fn()} onReject={vi.fn()} />)
        fireEvent.pointerDown(screen.getByRole("button", { name: "Nota fiscal" }), { button: 0, ctrlKey: false, pointerType: "mouse" })
        fireEvent.click(await screen.findByRole("menuitem", { name: "Câmera" }))
        expect(await screen.findByRole("dialog", { name: "Nota fiscal: Câmera" })).toBeTruthy()
        await waitRunning()
        expect(requested()).toEqual(["environment"])
    })
})
