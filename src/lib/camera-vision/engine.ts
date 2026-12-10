import { withBasePath } from "@/lib/base-path"
import type { Observation } from "./framing"
import { CAMERA_VISION_MODELS, MEDIAPIPE_WASM_DIR, type CameraVisionModel, type CameraVisionModelId } from "./models"
import type { VisionDelegate, VisionRequest, VisionResponse } from "./protocol"

/**
 * Motor do reconhecimento na página: cria o worker do segmentador só quando a câmera pede (este módulo entra por
 * `import()`), espera o modelo carregar e responde um quadro por vez. Começa na GPU; se ela falhar ao carregar, ou se o
 * worker avisar que está lenta nos quadros reais, um worker novo na CPU assume (o antigo termina o quadro em análise e
 * é encerrado). Um motor por modelo durante a sessão da página, reaproveitado entre aberturas; falha ou demora na carga
 * desiste e libera nova tentativa depois.
 */

export interface VisionResult {
    observation: Observation
    /** Duração da análise no worker. */
    ms: number
}

export interface VisionEngine {
    readonly delegate: VisionDelegate
    /**
     * Analisa o quadro (o bitmap é transferido e fechado pelo worker). No máximo uma análise em andamento por motor,
     * entre todas as aberturas da câmera: com outra pendente (ex.: a de uma abertura já fechada), o quadro é
     * descartado na hora (bitmap fechado) e a resposta é `null`, sem enfileirar nada no worker.
     */
    analyze(bitmap: ImageBitmap, withQuad: boolean): Promise<VisionResult | null>
}

interface WorkerHandle {
    delegate: VisionDelegate
    analyze(bitmap: ImageBitmap, withQuad: boolean): Promise<VisionResult>
    /** Encerra depois do quadro em análise. */
    retire(): void
}

/**
 * A falha de carga não aparece na tela (a câmera segue manual, sem alerta): fica só no console, com o modelo, o
 * delegado e o motivo, para o diagnóstico pelo `chrome://inspect`.
 */
function warnLoadFailure(model: CameraVisionModelId, delegate: VisionDelegate, error: unknown) {
    console.warn(`[camera-vision] Falha ao carregar o reconhecimento (${model}, ${delegate}): ${error instanceof Error ? error.message : String(error)}`)
}

const absolute = (path: string) => new URL(withBasePath(path), self.location.origin).href

/** Um worker com um delegado; resolve quando o modelo está pronto. */
function startWorker(definition: CameraVisionModel, delegate: VisionDelegate, onSlow: () => void): Promise<WorkerHandle> {
    const worker = new Worker(new URL("./vision.worker.ts", import.meta.url), { type: "module", name: `camera-vision-${delegate.toLowerCase()}` })
    const pending = new Map<number, { resolve: (result: VisionResult) => void; reject: (error: Error) => void }>()
    let next = 0
    let broken = false
    let retiring = false

    const stop = (message: string) => {
        broken = true
        worker.terminate()
        pending.forEach(({ reject }) => reject(new Error(message)))
        pending.clear()
    }

    return new Promise<WorkerHandle>((resolve, reject) => {
        const timer = setTimeout(() => {
            stop("Tempo esgotado")
            reject(new Error("Tempo esgotado ao carregar o reconhecimento"))
        }, definition.loadTimeoutMs)

        worker.onerror = (event) => {
            event.preventDefault?.()
            clearTimeout(timer)
            stop("Worker falhou")
            reject(new Error("Worker falhou"))
        }
        worker.onmessage = (event: MessageEvent<VisionResponse>) => {
            const message = event.data
            if (message.type === "ready") {
                clearTimeout(timer)
                resolve({
                    delegate: message.delegate,
                    analyze(bitmap, withQuad) {
                        if (broken || retiring) {
                            bitmap.close()
                            return Promise.reject(new Error("Motor indisponível"))
                        }
                        const id = ++next
                        return new Promise<VisionResult>((done, fail) => {
                            pending.set(id, { resolve: done, reject: fail })
                            worker.postMessage({ type: "analyze", id, bitmap, withQuad } satisfies VisionRequest, [bitmap])
                        })
                    },
                    retire() {
                        retiring = true
                        if (!pending.size) worker.terminate()
                    },
                })
            } else if (message.type === "load-error") {
                clearTimeout(timer)
                stop(message.message)
                reject(new Error(message.message))
            } else if (message.type === "slow") onSlow()
            else {
                const entry = pending.get(message.id)
                if (!entry) return
                pending.delete(message.id)
                if (message.type === "result") entry.resolve({ observation: message.observation, ms: message.ms })
                else entry.reject(new Error(message.message))
                if (retiring && !pending.size) worker.terminate()
            }
        }
        worker.postMessage({ type: "load", wasmBase: absolute(MEDIAPIPE_WASM_DIR), modelUrl: absolute(definition.path), api: definition.api, delegate } satisfies VisionRequest)
    })
}

async function createEngine(model: CameraVisionModelId): Promise<VisionEngine> {
    const definition = CAMERA_VISION_MODELS[model]
    let current: WorkerHandle
    let switching = false
    const toCpu = () => {
        if (switching || current.delegate === "CPU") return
        switching = true
        void startWorker(definition, "CPU", () => undefined)
            .then((cpu) => {
                const gpu = current
                current = cpu
                gpu.retire()
            })
            // A GPU já pronta continua atendendo (lenta) como reserva; só fica o motivo no console.
            .catch((error: unknown) => warnLoadFailure(model, "CPU", error))
    }
    try {
        current = await startWorker(definition, "GPU", () => toCpu())
    } catch (error) {
        warnLoadFailure(model, "GPU", error)
        try {
            current = await startWorker(definition, "CPU", () => undefined)
        } catch (cpuError) {
            warnLoadFailure(model, "CPU", cpuError)
            throw cpuError
        }
    }
    let inFlight = false
    return {
        get delegate() {
            return current.delegate
        },
        async analyze(bitmap, withQuad) {
            if (inFlight) {
                bitmap.close()
                return null
            }
            inFlight = true
            try {
                return await current.analyze(bitmap, withQuad)
            } finally {
                inFlight = false
            }
        },
    }
}

const engines = new Map<CameraVisionModelId, Promise<VisionEngine>>()

/** Motor do modelo (criado na primeira vez); rejeita sem Worker, sem `createImageBitmap` ou se a carga falhar. */
export function loadVisionEngine(model: CameraVisionModelId): Promise<VisionEngine> {
    const cached = engines.get(model)
    if (cached) return cached
    const created = (async () => {
        if (typeof Worker === "undefined" || typeof createImageBitmap === "undefined" || typeof OffscreenCanvas === "undefined") throw new Error("Navegador sem suporte ao reconhecimento")
        return createEngine(model)
    })()
    created.catch(() => engines.delete(model))
    engines.set(model, created)
    return created
}
