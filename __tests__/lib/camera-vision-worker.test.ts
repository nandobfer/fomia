import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import type { VisionRequest, VisionResponse } from "@/lib/camera-vision/protocol"

/**
 * Entrada `load` do worker real (`vision.worker.ts`) num escopo de worker clássico, como o build com webpack gera: o
 * `importScripts` do ES module do WASM dá `SyntaxError`. O MediaPipe é simulado com o mesmo contrato do carregador
 * da 1.3.0 (tenta `importScripts`; só em `TypeError` cai no `self.import`), chamado ao criar a tarefa. Sem o desvio
 * instalado antes do segmentador, a resposta é `load-error`; com ele, `ready`.
 */

const BASE = "https://app.test/vendor/mediapipe/r2/1.3.0"
const WASM_LOADER = `${BASE}/vision_wasm_module_internal.js`
const loaderPaths: string[] = []

/** Carregador do MediaPipe: `importScripts` global; em `TypeError`, `self.import` (aqui só registrado, sem rede). */
function mediapipeLoadScript(url: string) {
    const scope = globalThis as unknown as { importScripts: (url: string) => void; import?: unknown }
    try {
        scope.importScripts(url)
    } catch (error) {
        if (!(error instanceof TypeError)) throw error
        if (typeof scope.import !== "function") throw new Error("Sem self.import")
        loaderPaths.push(url)
    }
}

const fakeTask = () => ({
    segment: () => ({ confidenceMasks: [{ width: 2, height: 2, getAsFloat32Array: () => new Float32Array([0, 1, 1, 0]) }], close: vi.fn() }),
    close: vi.fn(),
})

vi.mock("@mediapipe/tasks-vision", () => ({
    FilesetResolver: { forVisionTasks: vi.fn(async (base: string) => ({ wasmLoaderPath: `${base}/vision_wasm_module_internal.js`, wasmBinaryPath: `${base}/vision_wasm_module_internal.wasm` })) },
    InteractiveSegmenterLegacy: {
        createFromOptions: vi.fn(async (fileset: { wasmLoaderPath: string }) => {
            mediapipeLoadScript(fileset.wasmLoaderPath)
            return fakeTask()
        }),
    },
    InteractiveSegmenter: { createFromOptions: vi.fn() },
}))

type Global = Record<string, unknown>
const g = globalThis as unknown as Global
const installed = ["self", "importScripts", "postMessage", "onmessage", "import", "OffscreenCanvas", "createImageBitmap", "ModuleFactory"]
let saved: Record<string, PropertyDescriptor | undefined> = {}
const chunks: string[] = []
const posted: VisionResponse[] = []

beforeEach(() => {
    saved = Object.fromEntries(installed.map((key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)]))
    loaderPaths.length = 0
    chunks.length = 0
    posted.length = 0
    g.self = globalThis
    // Worker clássico: o ES module do MediaPipe dá `SyntaxError`; os chunks do webpack só executam.
    g.importScripts = (...urls: string[]) => {
        for (const url of urls) {
            if (url.startsWith(BASE)) throw new SyntaxError("Unexpected token 'export'")
            chunks.push(url)
        }
    }
    g.postMessage = (message: VisionResponse) => posted.push(message)
    g.OffscreenCanvas = class {
        constructor(
            readonly width: number,
            readonly height: number,
        ) {}
        getContext() {
            return { fillStyle: "", fillRect: () => undefined }
        }
    }
    g.createImageBitmap = async () => ({ close: () => undefined, width: 96, height: 128 })
})

afterEach(() => {
    for (const key of installed) {
        const descriptor = saved[key]
        if (descriptor) Object.defineProperty(globalThis, key, descriptor)
        else delete g[key]
    }
    vi.resetModules()
})

async function sendLoad() {
    vi.resetModules()
    await import("@/lib/camera-vision/vision.worker")
    const onmessage = g.onmessage as (event: { data: VisionRequest }) => void
    onmessage({ data: { type: "load", wasmBase: BASE, modelUrl: "https://app.test/vendor/mediapipe/r2/models/magic_touch-e24338a7.tflite", api: "legacy", delegate: "CPU" } })
    await vi.waitFor(() => expect(posted.length).toBeGreaterThan(0))
}

describe("worker do segmentador num worker clássico (build com webpack)", () => {
    it("load responde ready: o WASM do MediaPipe vai pelo self.import, sem SyntaxError", async () => {
        await sendLoad()
        expect(posted).toEqual([{ type: "ready", delegate: "CPU" }])
        expect(loaderPaths).toEqual([WASM_LOADER])
    })

    it("o importScripts dos chunks do webpack continua funcionando depois do load", async () => {
        await sendLoad()
        ;(g.importScripts as (url: string) => void)("https://app.test/_next/static/chunks/8784.js")
        expect(chunks).toEqual(["https://app.test/_next/static/chunks/8784.js"])
    })
})
