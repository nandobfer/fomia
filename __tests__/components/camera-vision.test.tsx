/**
 * @vitest-environment happy-dom
 */
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest"
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { AUTO_HOLD_MS, MAX_RESULT_AGE_MS, type Observation } from "@/lib/camera-vision/framing"
import type { VisionRegion } from "@/lib/camera-vision/region"
import { framerMotionMock } from "../helpers/framer-motion"

/**
 * Câmera da foto com reconhecimento (segmentador mockado): destaque sobre o objeto, foto automática recortada (com
 * vibração), sem repetir o disparo, manual recortando o objeto ou a área visível, nota endireitada, pausa na captura e
 * na pinça, movimento reduzido e a câmera da FOM-7 quando o modelo não carrega.
 */

const motion = vi.hoisted(() => ({ reduced: false }))
vi.mock("framer-motion", () => framerMotionMock({ reducedMotion: () => motion.reduced }))

const engine = vi.hoisted(() => ({
    load: null as null | ((model: string) => Promise<unknown>),
    observation: null as null | (() => Observation),
    analyze: null as null | import("vitest").Mock<(bitmap: never, withQuad: boolean) => Promise<unknown>>,
    /** Com valor, as análises esperam esta promessa antes de responder (inferência lenta). */
    gate: null as null | Promise<void>,
}))
vi.mock("@/lib/camera-vision/engine", () => ({ loadVisionEngine: (model: string) => engine.load!(model) }))

const { PhotoPicker } = await import("@/components/ui/photo-picker")
const { captureTarget, expandRect, rectToFrame } = await import("@/lib/camera-vision/crop")
const { warpSize } = await import("@/lib/camera-vision/perspective")

const MIME = ["image/jpeg"]
const FRAME = { x: 0, y: 0, width: 1920, height: 1080 }
const RECT = { x: 0.2, y: 0.25, width: 0.6, height: 0.55 }
const region = (extra: Partial<VisionRegion> = {}): VisionRegion => ({ rect: RECT, coverage: 0.3, touchesEdge: false, closeUp: false, quad: null, ...extra })
const seen = (value: VisionRegion | null, motion: number | null = 1): Observation => ({ region: value, sharpness: 500, exposure: { mean: 120, clipped: 0 }, motion })

let tracks: { stop: ReturnType<typeof vi.fn> }[] = []
const getUserMedia = vi.fn(async () => {
    const track = { stop: vi.fn(), getCapabilities: () => ({}), getSettings: () => ({}), applyConstraints: vi.fn(async () => undefined) }
    tracks.push(track)
    const stream = new MediaStream()
    Object.defineProperty(stream, "getTracks", { value: () => [track] })
    Object.defineProperty(stream, "getVideoTracks", { value: () => [track] })
    return stream
})
/** `toBlob` responde `null` (falha) enquanto houver falhas pedidas; guarda o tamanho do canvas de cada chamada. */
let failBlobs = 0
let holdBlob: ((release: () => void) => void) | null = null
const blobCanvases: { width: number; height: number }[] = []
const toBlob = vi.fn(function (this: HTMLCanvasElement, callback: BlobCallback) {
    blobCanvases.push({ width: this.width, height: this.height })
    const deliver = () => callback(failBlobs-- > 0 ? null : new Blob([new Uint8Array(10)], { type: "image/jpeg" }))
    if (holdBlob) {
        const wait = holdBlob
        holdBlob = null
        wait(deliver)
    } else deliver()
})
const drawImage = vi.fn()
const putImageData = vi.fn()
const context = {
    drawImage,
    putImageData,
    getImageData: (_x: number, _y: number, width: number, height: number) => ({ data: new Uint8ClampedArray(width * height * 4), width, height }),
    createImageData: (width: number, height: number) => ({ data: new Uint8ClampedArray(width * height * 4), width, height }),
}
const vibrate = vi.fn()

/** Bitmaps criados pelo laço: a cópia cheia do vídeo (`full`) e a reduzida que vai ao modelo (`parent` = a cheia). */
interface FakeBitmap {
    id: number
    kind: "full" | "reduced"
    width: number
    height: number
    parent?: FakeBitmap
    /** `performance.now()` da cópia do vídeo: a mesma hora do quadro (`frame.at`), feita no mesmo passo. */
    createdAt: number
    close: import("vitest").Mock<() => void>
}
const bitmaps: FakeBitmap[] = []
/** Quadro cheio de cada análise que respondeu, na ordem. */
const resolvedSources: FakeBitmap[] = []
const createBitmap = vi.fn(async (source: unknown, ...args: unknown[]) => {
    const fromVideo = source instanceof HTMLVideoElement
    const options = (fromVideo ? args[4] : args[0]) as { resizeWidth?: number; resizeHeight?: number } | undefined
    const bitmap: FakeBitmap = {
        id: bitmaps.length + 1,
        kind: fromVideo ? "full" : "reduced",
        width: fromVideo ? (args[2] as number) : (options?.resizeWidth ?? 320),
        height: fromVideo ? (args[3] as number) : (options?.resizeHeight ?? 180),
        parent: fromVideo ? undefined : (source as FakeBitmap),
        createdAt: performance.now(),
        close: vi.fn(),
    }
    bitmaps.push(bitmap)
    return bitmap
})

function setup(options: { subject?: "produto" | "nota"; vision?: boolean } = {}) {
    const onAdd = vi.fn()
    render(<PhotoPicker label={options.subject === "nota" ? "Nota fiscal" : "Embalagens"} mimeTypes={MIME} maxBytes={1000} photos={[]} onAdd={onAdd} onRemove={vi.fn()} cameraSubject={options.subject} cameraVision={options.vision === false ? null : { model: "magic-touch" }} />)
    return { onAdd }
}
const openCamera = () => fireEvent.click(screen.getByRole("button", { name: /Câmera/ }))
const shutter = () => screen.getByRole("button", { name: "Tirar foto" }) as HTMLButtonElement
const waitRunning = () => waitFor(() => expect(shutter().disabled).toBe(false))
const sleep = (ms: number) => act(() => new Promise<void>((resolve) => setTimeout(resolve, ms)))
const analyzed = () => engine.analyze!.mock.calls.length
/** Recorte desenhado da última foto (`drawImage(video, sx, sy, w, h, ...)`). */
const lastCrop = () => {
    const call = drawImage.mock.calls.at(-1)!
    return { x: call[1], y: call[2], width: call[3], height: call[4] }
}
const rounded = (rect: { x: number; y: number; width: number; height: number }) => ({ x: Math.round(rect.x), y: Math.round(rect.y), width: Math.round(rect.width), height: Math.round(rect.height) })

describe("Câmera da foto com reconhecimento", () => {
    beforeEach(() => {
        vi.clearAllMocks()
        tracks = []
        failBlobs = 0
        holdBlob = null
        blobCanvases.length = 0
        motion.reduced = false
        engine.observation = () => seen(region())
        engine.gate = null
        bitmaps.length = 0
        resolvedSources.length = 0
        engine.analyze = vi.fn(async (bitmap: FakeBitmap) => {
            bitmap.close()
            // A observação é a do quadro enviado (congelada no envio), mesmo que a resposta demore.
            const observation = engine.observation!()
            if (engine.gate) await engine.gate
            resolvedSources.push(bitmap.parent!)
            return { observation, ms: 5 }
        })
        engine.load = async () => ({ delegate: "CPU", analyze: engine.analyze })
        Object.defineProperty(navigator, "mediaDevices", { configurable: true, value: { getUserMedia, enumerateDevices: async () => [], getSupportedConstraints: () => ({}) } })
        Object.defineProperty(navigator, "permissions", { configurable: true, value: { query: async () => ({ state: "prompt" }) } })
        Object.defineProperty(navigator, "vibrate", { configurable: true, value: vibrate })
        Object.defineProperty(window, "isSecureContext", { configurable: true, value: true })
        Object.defineProperty(HTMLMediaElement.prototype, "readyState", { configurable: true, get: () => 4 })
        Object.defineProperty(HTMLMediaElement.prototype, "play", { configurable: true, value: vi.fn(async () => undefined) })
        Object.defineProperty(HTMLVideoElement.prototype, "videoWidth", { configurable: true, get: () => 1920 })
        Object.defineProperty(HTMLVideoElement.prototype, "videoHeight", { configurable: true, get: () => 1080 })
        Object.defineProperty(HTMLCanvasElement.prototype, "getContext", { configurable: true, value: () => context })
        Object.defineProperty(HTMLCanvasElement.prototype, "toBlob", { configurable: true, value: toBlob })
        Object.defineProperty(globalThis, "createImageBitmap", { configurable: true, value: createBitmap })
    })
    afterEach(cleanup)

    it("destaca o objeto reconhecido: borda sobre o retângulo, resto escurecido, e anuncia", async () => {
        setup()
        openCamera()
        await waitRunning()
        const frame = await screen.findByTestId("camera-highlight-frame")
        expect(frame.style.left).toBe("20%")
        expect(frame.style.top).toBe("25%")
        expect(frame.style.width).toBe("60%")
        expect(frame.className).toContain("border-primary")
        expect(frame.getAttribute("data-pulse")).toBe("true")
        expect(screen.getByTestId("camera-highlight-dim-top")).toBeTruthy()
        expect(screen.getByTestId("camera-highlight").getAttribute("aria-hidden")).toBe("true")
        expect(screen.getByRole("status").textContent).toMatch(/Produto reconhecido|Foto em instantes/)
    })

    it("bem enquadrado, mostra o anel, vibra e tira a foto sozinha só com o produto e a margem; fecha a câmera", async () => {
        const { onAdd } = setup()
        openCamera()
        await waitRunning()
        await screen.findByTestId("camera-countdown")
        await waitFor(() => expect(onAdd).toHaveBeenCalledTimes(1), { timeout: 3000 })
        expect(vibrate).toHaveBeenCalledWith(30)
        // Sem medida da prévia (happy-dom), a área visível é o quadro inteiro.
        expect(rounded(lastCrop())).toEqual(rounded(rectToFrame(expandRect(RECT), FRAME)))
        expect((onAdd.mock.calls[0]![0] as File[])[0]!.name).toMatch(/^camera-\d+\.jpg$/)
        await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
    })

    it("depois de um disparo (que falhou), não dispara de novo até o objeto sair e voltar à mira", async () => {
        failBlobs = 1
        const { onAdd } = setup()
        openCamera()
        await waitRunning()
        await waitFor(() => expect(toBlob).toHaveBeenCalledTimes(1), { timeout: 3000 })
        expect(await screen.findByText("Não foi possível tirar a foto. Tente de novo.")).toBeTruthy()
        await sleep(1200)
        expect(toBlob).toHaveBeenCalledTimes(1)
        expect(screen.queryByTestId("camera-countdown")).toBeNull()
        // Sai da mira por mais de 400 ms e volta: arma de novo.
        engine.observation = () => seen(null)
        await waitFor(() => expect(screen.queryByTestId("camera-highlight")).toBeNull())
        await sleep(700)
        engine.observation = () => seen(region())
        await waitFor(() => expect(onAdd).toHaveBeenCalledTimes(1), { timeout: 3000 })
        expect(toBlob).toHaveBeenCalledTimes(2)
    }, 15_000)

    it("objeto mal enquadrado (encostado na borda) é destacado, mas não dispara", async () => {
        engine.observation = () => seen(region({ touchesEdge: true }))
        const { onAdd } = setup()
        openCamera()
        await waitRunning()
        await screen.findByTestId("camera-highlight-frame")
        await sleep(1200)
        expect(screen.queryByTestId("camera-countdown")).toBeNull()
        expect(onAdd).not.toHaveBeenCalled()
    })

    it("o manual recorta o objeto reconhecido; sem objeto, salva a área visível", async () => {
        engine.observation = () => seen(region({ touchesEdge: true }))
        const first = setup()
        openCamera()
        await waitRunning()
        await screen.findByTestId("camera-highlight-frame")
        fireEvent.click(shutter())
        await waitFor(() => expect(first.onAdd).toHaveBeenCalledTimes(1))
        expect(rounded(lastCrop())).toEqual(rounded(rectToFrame(expandRect(RECT), FRAME)))
        // O objeto reconhecido sai do próprio quadro analisado.
        expect((drawImage.mock.calls.at(-1)![0] as FakeBitmap).kind).toBe("full")
        cleanup()

        // Na mesma abertura: primeiro o objeto (destaque), depois análises recentes sem objeto (o destaque some).
        engine.observation = () => seen(region({ touchesEdge: true }))
        const second = setup()
        openCamera()
        await waitRunning()
        await screen.findByTestId("camera-highlight-frame")
        const before = resolvedSources.length
        engine.observation = () => seen(null)
        await waitFor(() => expect(screen.queryByTestId("camera-highlight-frame")).toBeNull())
        expect(resolvedSources.length).toBeGreaterThan(before)
        // A análise recente sem objeto não prende a foto a um quadro anterior ao toque: sai o vídeo de agora.
        fireEvent.click(shutter())
        await waitFor(() => expect(second.onAdd).toHaveBeenCalledTimes(1))
        expect(drawImage.mock.calls.at(-1)![0]).toBeInstanceOf(HTMLVideoElement)
        expect(rounded(lastCrop())).toEqual(FRAME)
    })

    it("análise que completaria a janela, mas chega mais de 1 s depois do quadro: cancela a contagem, sem vibração nem JPEG", async () => {
        // Relógio controlado: cada quadro é copiado numa hora conhecida (`frame.at`) e o resultado chega quando o teste quer.
        let clock = 0
        const realNow = vi.spyOn(performance, "now").mockImplementation(() => clock)
        onTestFinished(() => realNow.mockRestore())
        let release: () => void = () => undefined
        const held = new Promise<void>((resolve) => {
            release = resolve
        })
        let holdNext = false
        // Depois da resposta atrasada, as análises seguintes ficam pendentes: a decisão observada é só a dela.
        let frozen = false
        engine.analyze = vi.fn(async (bitmap: FakeBitmap) => {
            bitmap.close()
            const observation = engine.observation!()
            if (frozen) await new Promise<never>(() => undefined)
            if (holdNext) {
                holdNext = false
                await held
            }
            resolvedSources.push(bitmap.parent!)
            return { observation, ms: 5 }
        })
        engine.load = async () => ({ delegate: "CPU", analyze: engine.analyze })
        const { onAdd } = setup()
        openCamera()
        await waitRunning()
        // Quadros em 0, 100, …, 600 ms: a contagem começa em 100 ms e ainda não completou.
        for (let k = 0; k <= 6; k++) {
            clock = k * 100
            await waitFor(() => expect(resolvedSources).toHaveLength(k + 1))
        }
        expect(screen.getByTestId("camera-countdown")).toBeTruthy()
        expect(onAdd).not.toHaveBeenCalled()
        // O quadro de 700 ms completaria os 600 ms, mas a resposta só chega em 1800 ms.
        holdNext = true
        clock = 100 + AUTO_HOLD_MS
        await waitFor(() => expect(engine.analyze).toHaveBeenCalledTimes(8))
        clock = 100 + AUTO_HOLD_MS + MAX_RESULT_AGE_MS + 100
        frozen = true
        act(() => release())
        await waitFor(() => expect(resolvedSources).toHaveLength(8))
        await waitFor(() => expect(screen.queryByTestId("camera-countdown")).toBeNull())
        await sleep(50)
        expect(vibrate).not.toHaveBeenCalled()
        expect(toBlob).not.toHaveBeenCalled()
        expect(onAdd).not.toHaveBeenCalled()
    }, 10_000)

    it("foto de perto (tabela nutricional): sai sozinha com a área visível", async () => {
        engine.observation = () => seen(region({ rect: { x: 0, y: 0, width: 1, height: 1 }, coverage: 0.95, touchesEdge: true, closeUp: true }))
        const { onAdd } = setup()
        openCamera()
        await waitRunning()
        await waitFor(() => expect(onAdd).toHaveBeenCalledTimes(1), { timeout: 3000 })
        expect(rounded(lastCrop())).toEqual(FRAME)
    })

    it("foto de perto com o conteúdo deslizando (nota comprida): destaca, mas não dispara", async () => {
        engine.observation = () => seen(region({ rect: { x: 0, y: 0, width: 1, height: 1 }, coverage: 0.95, touchesEdge: true, closeUp: true }), 30)
        const { onAdd } = setup({ subject: "nota" })
        openCamera()
        await waitRunning()
        await screen.findByTestId("camera-highlight-frame")
        await sleep(1200)
        expect(screen.queryByTestId("camera-countdown")).toBeNull()
        expect(onAdd).not.toHaveBeenCalled()
    })

    it("a foto automática sai do próprio quadro analisado (cópia cheia), não do vídeo ao vivo", async () => {
        const { onAdd } = setup()
        openCamera()
        await waitRunning()
        await waitFor(() => expect(onAdd).toHaveBeenCalledTimes(1), { timeout: 3000 })
        const drawn = drawImage.mock.calls.at(-1)![0] as FakeBitmap
        expect(drawn).not.toBeInstanceOf(HTMLVideoElement)
        expect(drawn.kind).toBe("full")
        // O quadro cheio da análise que disparou, com o recorte do objeto dela.
        expect(drawn).toBe(resolvedSources.at(-1))
        expect(rounded(lastCrop())).toEqual(rounded(rectToFrame(expandRect(RECT), FRAME)))
    })

    it("só as cópias cheias das duas últimas análises ficam abertas; fechar a câmera fecha todas", async () => {
        engine.observation = () => seen(region({ touchesEdge: true }))
        setup()
        openCamera()
        await waitRunning()
        await waitFor(() => expect(resolvedSources.length).toBeGreaterThanOrEqual(4))
        const open = () => bitmaps.filter((bitmap) => bitmap.kind === "full" && bitmap.close.mock.calls.length === 0)
        expect(open().length).toBeLessThanOrEqual(3)
        fireEvent.click(screen.getByRole("button", { name: "Fechar câmera" }))
        await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
        await sleep(50)
        expect(open()).toEqual([])
    })

    it("o fim do anel sem análise nova não tira a foto; a análise atrasada com o objeto em outro lugar recomeça a contagem", async () => {
        const { onAdd } = setup()
        openCamera()
        await waitRunning()
        await screen.findByTestId("camera-countdown")
        // A próxima inferência fica pendente além do fim do anel.
        let release: () => void = () => undefined
        engine.gate = new Promise<void>((resolve) => {
            release = resolve
        })
        await sleep(1000)
        expect(onAdd).not.toHaveBeenCalled()
        expect(vibrate).not.toHaveBeenCalled()
        expect(toBlob).not.toHaveBeenCalled()
        // Chega com a embalagem movida: nada de foto com o retângulo antigo.
        engine.observation = () => seen(region({ rect: { x: 0.05, y: 0.3, width: 0.6, height: 0.55 } }))
        engine.gate = null
        act(() => release())
        await sleep(150)
        expect(onAdd).not.toHaveBeenCalled()
        expect(vibrate).not.toHaveBeenCalled()
    })

    it("pinça depois de o anel aparecer: cancela a contagem, sem vibração nem foto", async () => {
        const { onAdd } = setup()
        openCamera()
        await waitRunning()
        await screen.findByTestId("camera-countdown")
        const preview = screen.getByTestId("camera-capture-preview")
        const touch = (type: "pointerDown" | "pointerMove" | "pointerUp", id: number, x: number) => fireEvent[type](preview, { pointerId: id, clientX: x, clientY: 400, pointerType: "touch", button: 0, isPrimary: id === 1 })
        touch("pointerDown", 1, 100)
        touch("pointerDown", 2, 200)
        touch("pointerMove", 2, 260)
        await waitFor(() => expect(screen.queryByTestId("camera-countdown")).toBeNull())
        touch("pointerUp", 2, 260)
        touch("pointerUp", 1, 100)
        await sleep(600)
        expect(vibrate).not.toHaveBeenCalled()
        expect(toBlob).not.toHaveBeenCalled()
        // Depois do ajuste do zoom, a contagem recomeça do zero com quadros da nova escala (não sai na hora).
        await screen.findByTestId("camera-highlight-frame", undefined, { timeout: 2000 })
        const resumed = performance.now()
        await waitFor(() => expect(onAdd).toHaveBeenCalledTimes(1), { timeout: 3000 })
        expect(performance.now() - resumed).toBeGreaterThanOrEqual(500)
    }, 10_000)

    it("nota com os 4 cantos: pede os cantos ao reconhecimento e salva a nota endireitada", async () => {
        const quad = [
            { x: 0.27, y: 0.15 },
            { x: 0.75, y: 0.18 },
            { x: 0.73, y: 0.85 },
            { x: 0.25, y: 0.82 },
        ] as const
        engine.observation = () => seen(region({ rect: { x: 0.25, y: 0.15, width: 0.5, height: 0.7 }, quad }))
        const { onAdd } = setup({ subject: "nota" })
        openCamera()
        await waitRunning()
        await waitFor(() => expect(onAdd).toHaveBeenCalledTimes(1), { timeout: 3000 })
        expect(engine.analyze!.mock.calls[0]![1]).toBe(true)
        expect(putImageData).toHaveBeenCalledTimes(1)
        const target = captureTarget(engine.observation().region, FRAME, "nota")
        const local = target.quad!.map((point) => ({ x: point.x - Math.round(target.crop.x), y: point.y - Math.round(target.crop.y) })) as unknown as Parameters<typeof warpSize>[0]
        expect(blobCanvases[0]).toEqual(warpSize(local))
        expect(screen.queryByRole("dialog", { name: "Nota fiscal: Câmera" })).toBeNull()
    })

    it("produto não pede os cantos", async () => {
        setup()
        openCamera()
        await waitRunning()
        await waitFor(() => expect(analyzed()).toBeGreaterThan(0))
        expect(engine.analyze!.mock.calls[0]![1]).toBe(false)
    })

    it("pausa a análise durante a captura", async () => {
        engine.observation = () => seen(null)
        const { onAdd } = setup()
        openCamera()
        await waitRunning()
        await waitFor(() => expect(analyzed()).toBeGreaterThan(0))
        let release: (() => void) | null = null
        holdBlob = (deliver) => {
            release = deliver
        }
        fireEvent.click(shutter())
        await waitFor(() => expect(release).not.toBeNull())
        await sleep(100)
        const during = analyzed()
        await sleep(400)
        expect(analyzed()).toBe(during)
        act(() => release!())
        await waitFor(() => expect(onAdd).toHaveBeenCalledTimes(1))
    })

    it("pausa a análise e esconde o destaque durante a pinça", async () => {
        setup({ vision: true })
        engine.observation = () => seen(region({ touchesEdge: true }))
        openCamera()
        await waitRunning()
        await screen.findByTestId("camera-highlight-frame")
        const preview = screen.getByTestId("camera-capture-preview")
        const touch = (type: "pointerDown" | "pointerMove", id: number, x: number) => fireEvent[type](preview, { pointerId: id, clientX: x, clientY: 400, pointerType: "touch", button: 0, isPrimary: id === 1 })
        touch("pointerDown", 1, 100)
        touch("pointerDown", 2, 200)
        touch("pointerMove", 2, 260)
        await waitFor(() => expect(screen.queryByTestId("camera-highlight")).toBeNull())
        const during = analyzed()
        await sleep(300)
        expect(analyzed()).toBe(during)
    })

    it("com movimento reduzido, a borda não pulsa", async () => {
        motion.reduced = true
        engine.observation = () => seen(region({ touchesEdge: true }))
        setup()
        openCamera()
        await waitRunning()
        const frame = await screen.findByTestId("camera-highlight-frame")
        expect(frame.getAttribute("data-pulse")).toBeNull()
    })

    it("enquanto o modelo carrega, avisa sem bloquear: o manual tira a foto da área visível", async () => {
        engine.load = () => new Promise(() => undefined)
        const { onAdd } = setup()
        openCamera()
        await waitRunning()
        expect(screen.getByTestId("camera-vision-preparing").textContent).toBe("Preparando reconhecimento…")
        fireEvent.click(shutter())
        await waitFor(() => expect(onAdd).toHaveBeenCalledTimes(1))
        expect(rounded(lastCrop())).toEqual(FRAME)
    })

    it("sem suporte ao modelo, funciona como a câmera da FOM-7: sem aviso, sem destaque e o manual em destaque", async () => {
        engine.load = async () => {
            throw new Error("sem suporte")
        }
        const { onAdd } = setup()
        openCamera()
        await waitRunning()
        await sleep(200)
        expect(screen.queryByRole("alert")).toBeNull()
        expect(screen.queryByTestId("camera-vision-preparing")).toBeNull()
        expect(screen.queryByTestId("camera-highlight")).toBeNull()
        expect(shutter().getAttribute("data-discreet")).toBeNull()
        fireEvent.click(shutter())
        await waitFor(() => expect(onAdd).toHaveBeenCalledTimes(1))
        expect(rounded(lastCrop())).toEqual(FRAME)
    })

    it("falhas seguidas na análise desligam o reconhecimento em silêncio", async () => {
        engine.analyze = vi.fn(async () => {
            throw new Error("falhou")
        })
        engine.load = async () => ({ delegate: "CPU", analyze: engine.analyze })
        setup()
        openCamera()
        await waitRunning()
        await waitFor(() => expect(analyzed()).toBeGreaterThanOrEqual(3))
        await sleep(300)
        const stopped = analyzed()
        await sleep(300)
        expect(analyzed()).toBe(stopped)
        expect(screen.queryByRole("alert")).toBeNull()
    })

    it("o manual fica discreto com o reconhecimento ativo", async () => {
        setup()
        engine.observation = () => seen(region({ touchesEdge: true }))
        openCamera()
        await waitRunning()
        await screen.findByTestId("camera-highlight-frame")
        expect(shutter().getAttribute("data-discreet")).toBe("true")
    })

    it("sem reconhecimento configurado, nenhum modelo é carregado", async () => {
        const load = vi.fn(engine.load!)
        engine.load = load
        setup({ vision: false })
        openCamera()
        await waitRunning()
        await sleep(100)
        expect(load).not.toHaveBeenCalled()
        expect(screen.getByRole("dialog").textContent).toContain("Aponte a câmera e toque em Tirar foto.")
    })
})
