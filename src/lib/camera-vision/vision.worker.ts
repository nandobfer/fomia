import { FilesetResolver, InteractiveSegmenter, InteractiveSegmenterLegacy, type BrushMode, type MPMask } from "@mediapipe/tasks-vision"
import { analyzeFrame } from "./analyze"
import { gpuSpeedProbe } from "./delegate"
import type { VisionDelegate, VisionRequest, VisionResponse } from "./protocol"

/**
 * Worker do segmentador (fora da thread da página, para a prévia não travar). Carrega o WASM e o modelo servidos pelo
 * app, tenta a GPU e cai na CPU, e responde cada quadro com a observação já calculada (região, nitidez e exposição):
 * a máscara não sai daqui.
 */

interface WorkerScope {
    postMessage(message: VisionResponse): void
    onmessage: ((event: MessageEvent<VisionRequest>) => void) | null
    /** Usado pelo carregador do MediaPipe num worker de módulo (sem `importScripts`). */
    import?: (url: string) => Promise<unknown>
}

const scope = self as unknown as WorkerScope
/**
 * O carregador cai em `self.import` quando `importScripts` não existe (o `import()` direto seria reescrito pelo
 * bundler). Ele apaga `self.ModuleFactory` depois de criar cada tarefa, e um segundo `import()` do mesmo arquivo não o
 * executa de novo: a fábrica volta pelo `default` do módulo (necessário na segunda tarefa, ex.: GPU → CPU).
 */
scope.import = async (url: string) => {
    const loaded = (await import(/* webpackIgnore: true */ /* turbopackIgnore: true */ url)) as { default?: unknown }
    const global = self as unknown as { ModuleFactory?: unknown }
    global.ModuleFactory ??= loaded.default
    return loaded
}

const CENTER = { x: 0.5, y: 0.5 }
/** `BrushMode.POSITIVE`: o enum só existe nos tipos do pacote (não é exportado em tempo de execução). */
const POSITIVE = 1 as BrushMode

interface Segmenter {
    segment(bitmap: ImageBitmap): { data: Float32Array; width: number; height: number }
    close(): void
}

const readMask = (mask: MPMask) => ({ data: mask.getAsFloat32Array(), width: mask.width, height: mask.height })

async function createSegmenter(request: Extract<VisionRequest, { type: "load" }>, delegate: VisionDelegate): Promise<Segmenter> {
    const fileset = await FilesetResolver.forVisionTasks(request.wasmBase, true)
    const canvas = new OffscreenCanvas(1, 1)
    if (request.api === "legacy") {
        const task = await InteractiveSegmenterLegacy.createFromOptions(fileset, { baseOptions: { modelAssetPath: request.modelUrl, delegate }, canvas, outputConfidenceMasks: true, outputCategoryMask: false })
        return {
            segment: (bitmap) => {
                const result = task.segment(bitmap, { keypoint: CENTER })
                try {
                    const mask = result.confidenceMasks?.[0]
                    if (!mask) throw new Error("Sem máscara")
                    return readMask(mask)
                } finally {
                    result.close()
                }
            },
            close: () => task.close(),
        }
    }
    const task = await InteractiveSegmenter.createFromOptions(fileset, { baseOptions: { modelAssetPath: request.modelUrl, delegate }, canvas })
    return {
        segment: (bitmap) => {
            task.setImage(bitmap)
            const mask = task.segment([{ brushMode: POSITIVE, point: [CENTER], isCompleted: true }])
            try {
                return readMask(mask)
            } finally {
                mask.close()
            }
        },
        close: () => task.close(),
    }
}

let segmenter: Segmenter | null = null
let pixels: OffscreenCanvasRenderingContext2D | null = null
/** Tons do quadro analisado antes, para medir o movimento do conteúdo (foto de perto). */
let previousGray: Float32Array | null = null
/** Só na GPU: mede os primeiros quadros e avisa a página se estiver lenta (ela troca por um worker na CPU). */
let probe: ((ms: number) => boolean | null) | null = null

/**
 * Confere o segmentador com um quadro de verdade (um retângulo claro no centro): a GPU pode criar a tarefa e falhar
 * só na inferência, ou devolver a máscara toda zerada (visto no Interactive Segmenter novo com GPU emulada).
 */
async function warmUp(candidate: Segmenter) {
    const canvas = new OffscreenCanvas(96, 128)
    const context = canvas.getContext("2d")
    if (context) {
        context.fillStyle = "#404040"
        context.fillRect(0, 0, 96, 128)
        context.fillStyle = "#f0f0f0"
        context.fillRect(24, 32, 48, 64)
    }
    const bitmap = await createImageBitmap(canvas)
    try {
        const mask = candidate.segment(bitmap)
        if (!mask.data.some((value) => value > 0)) throw new Error("Máscara vazia")
    } finally {
        bitmap.close()
    }
}

async function load(request: Extract<VisionRequest, { type: "load" }>) {
    let candidate: Segmenter | null = null
    try {
        candidate = await createSegmenter(request, request.delegate)
        await warmUp(candidate)
        segmenter = candidate
        probe = request.delegate === "GPU" ? gpuSpeedProbe() : null
        scope.postMessage({ type: "ready", delegate: request.delegate })
    } catch (error) {
        candidate?.close()
        scope.postMessage({ type: "load-error", message: error instanceof Error ? error.message : "Falha ao carregar" })
    }
}

function analyze(request: Extract<VisionRequest, { type: "analyze" }>) {
    const { bitmap } = request
    const started = performance.now()
    try {
        if (!segmenter) throw new Error("Segmentador não carregado")
        const mask = segmenter.segment(bitmap)
        if (probe?.(performance.now() - started)) scope.postMessage({ type: "slow" })
        if (!pixels || pixels.canvas.width !== bitmap.width || pixels.canvas.height !== bitmap.height) pixels = new OffscreenCanvas(bitmap.width, bitmap.height).getContext("2d", { willReadFrequently: true })
        if (!pixels) throw new Error("Sem canvas 2D")
        pixels.drawImage(bitmap, 0, 0)
        const rgba = pixels.getImageData(0, 0, bitmap.width, bitmap.height).data
        const { observation, gray } = analyzeFrame({ mask: mask.data, maskWidth: mask.width, maskHeight: mask.height, rgba, width: bitmap.width, height: bitmap.height, withQuad: request.withQuad, previousGray })
        previousGray = gray
        scope.postMessage({ type: "result", id: request.id, observation, ms: performance.now() - started })
    } catch (error) {
        scope.postMessage({ type: "analyze-error", id: request.id, message: error instanceof Error ? error.message : "Falha" })
    } finally {
        bitmap.close()
    }
}

scope.onmessage = (event) => {
    const request = event.data
    if (request.type === "load") void load(request)
    else if (request.type === "analyze") analyze(request)
    else {
        segmenter?.close()
        segmenter = null
    }
}
