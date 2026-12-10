import type { Observation } from "./framing"
import type { CameraVisionModel } from "./models"

/** Mensagens entre a câmera (thread da página) e o worker do segmentador. */

export type VisionDelegate = "GPU" | "CPU"

export type VisionRequest =
    | { type: "load"; wasmBase: string; modelUrl: string; api: CameraVisionModel["api"]; delegate: VisionDelegate }
    | { type: "analyze"; id: number; bitmap: ImageBitmap; withQuad: boolean }
    | { type: "close" }

export type VisionResponse =
    | { type: "ready"; delegate: VisionDelegate }
    | { type: "load-error"; message: string }
    /** A GPU está lenta nos quadros reais: a página troca por um worker na CPU. */
    | { type: "slow" }
    | { type: "result"; id: number; observation: Observation; ms: number }
    | { type: "analyze-error"; id: number; message: string }
