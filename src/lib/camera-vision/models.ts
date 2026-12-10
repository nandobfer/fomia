/**
 * Modelos do reconhecimento da câmera da foto (MediaPipe Interactive Segmenter), servidos pelo próprio app em
 * `public/vendor/mediapipe/<revisão>/`, nunca por CDN. Os caminhos levam a versão (WASM) ou o começo do SHA-256 (modelos): o
 * arquivo de um caminho nunca muda, então o cache é imutável.
 */

/** Versão do `@mediapipe/tasks-vision` instalada; o WASM em `public/` é o dela (conferido por teste). */
export const MEDIAPIPE_VERSION = "1.3.0"
/**
 * Revisão dos caminhos servidos. Até a r1 (`/vendor/mediapipe/1.3.0/…` e `/vendor/mediapipe/models/…`), `/vendor`
 * passava pelo login: sem sessão, o 307 para a entrada saía com o cache imutável de um ano e podia ficar guardado no
 * navegador. Hoje `/vendor` é público; a revisão nova troca as URLs para que nenhum redirecionamento antigo seja usado.
 * Suba-a sempre que um caminho já servido puder ter ficado com uma resposta errada em cache.
 */
export const MEDIAPIPE_ASSETS_DIR = "/vendor/mediapipe/r2"
export const MEDIAPIPE_WASM_DIR = `${MEDIAPIPE_ASSETS_DIR}/${MEDIAPIPE_VERSION}`
/** Variante ES module: a única que carrega dentro de um Web Worker de módulo. */
export const MEDIAPIPE_WASM_FILES = ["vision_wasm_module_internal.js", "vision_wasm_module_internal.wasm"] as const
export const MEDIAPIPE_WASM_BYTES = 14_936_553

export const CAMERA_VISION_MODEL_IDS = ["magic-touch", "interactive-segmentation"] as const
export type CameraVisionModelId = (typeof CAMERA_VISION_MODEL_IDS)[number]

export interface CameraVisionModel {
    id: CameraVisionModelId
    label: string
    /** `legacy`: `InteractiveSegmenterLegacy` (um passo por quadro); `split`: `InteractiveSegmenter` (`setImage` + `segment`). */
    api: "legacy" | "split"
    path: string
    bytes: number
    sha256: string
    note: string
    /** Tempo máximo para baixar e preparar (inclui medir GPU e CPU) antes de desistir. */
    loadTimeoutMs: number
}

export const CAMERA_VISION_MODELS: Record<CameraVisionModelId, CameraVisionModel> = {
    "magic-touch": {
        id: "magic-touch",
        label: "MagicTouch clássico",
        api: "legacy",
        path: `${MEDIAPIPE_ASSETS_DIR}/models/magic_touch-e24338a7.tflite`,
        bytes: 6_227_884,
        sha256: "e24338a717c1b7ad8d159666677ef400babb7f33b8ad60c4d96db4ecf694cd25",
        note: "Mais leve e rápido: recomendado para reconhecer ao vivo na prévia.",
        loadTimeoutMs: 20_000,
    },
    "interactive-segmentation": {
        id: "interactive-segmentation",
        label: "Interactive Segmenter",
        api: "split",
        path: `${MEDIAPIPE_ASSETS_DIR}/models/interactive_segmentation-38431bc6.task`,
        bytes: 30_525_312,
        sha256: "38431bc66b883404e8397f74c3579404315b9b52b04a46c6346fe906a7309b03",
        note: "Contornos mais precisos, mas download de 30 MB e reconhecimento mais lento, sobretudo em celulares simples.",
        loadTimeoutMs: 60_000,
    },
}

export const DEFAULT_CAMERA_VISION_MODEL: CameraVisionModelId = "magic-touch"

/** O que a câmera fotografa: muda só o recorte (a nota tenta os 4 cantos para endireitar). */
export type CameraSubject = "produto" | "nota"

/** Reconhecimento ligado na câmera, com o modelo escolhido em Integrações › Agentes. */
export interface CameraVisionConfig {
    model: CameraVisionModelId
}

/** Tamanho do download em MB, para a tela ("6,2 MB"). */
export const megabytes = (bytes: number) => `${(bytes / 1_000_000).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} MB`
