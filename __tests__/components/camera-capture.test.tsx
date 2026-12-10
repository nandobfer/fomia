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
    const track: FakeTrack = { facing, stop: vi.fn() }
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
        lenses = ["environment", "user"]
        idealPick = null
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
        expect(getUserMedia).toHaveBeenCalledWith({ video: { facingMode: { exact: "environment" }, width: { ideal: 3840 }, height: { ideal: 2160 } }, audio: false })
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
            fireEvent.click(screen.getByRole("button", { name: "Galeria", hidden: true }))
            expect(galleryClick).toHaveBeenCalledTimes(1)
            expect(activeTracks()).toEqual([])
        } finally {
            style.remove()
        }
    })
})
