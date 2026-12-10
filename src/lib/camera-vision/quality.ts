import type { NormRect } from "./region"

/**
 * Qualidade do quadro reduzido enviado ao modelo: nitidez (variância do Laplaciano) e exposição, medidas só no recorte
 * do objeto (ou no quadro inteiro, sem objeto). Os limiares são de partida, calibrados na prévia.
 */

/** Variância mínima do Laplaciano (tons 0–255, quadro com ~320 px no lado maior). */
export const SHARPNESS_MIN = 40
export const EXPOSURE_MEAN_MIN = 40
export const EXPOSURE_MEAN_MAX = 215
/** Fração máxima de pixels estourados (≥ 250). */
export const EXPOSURE_CLIPPED_MAX = 0.15

export interface Exposure {
    mean: number
    clipped: number
}

/** Tons de cinza (luma BT.601) de um RGBA. */
export function toGray(rgba: ArrayLike<number>, width: number, height: number): Float32Array {
    const gray = new Float32Array(width * height)
    for (let i = 0; i < gray.length; i++) gray[i] = 0.299 * rgba[i * 4]! + 0.587 * rgba[i * 4 + 1]! + 0.114 * rgba[i * 4 + 2]!
    return gray
}

interface PixelBox {
    x0: number
    y0: number
    x1: number
    y1: number
}

function boxOf(width: number, height: number, rect?: NormRect | null): PixelBox {
    if (!rect) return { x0: 0, y0: 0, x1: width, y1: height }
    const x0 = Math.max(0, Math.floor(rect.x * width))
    const y0 = Math.max(0, Math.floor(rect.y * height))
    return { x0, y0, x1: Math.min(width, Math.max(x0 + 1, Math.ceil((rect.x + rect.width) * width))), y1: Math.min(height, Math.max(y0 + 1, Math.ceil((rect.y + rect.height) * height))) }
}

/** Variância do Laplaciano (vizinhança 4) no recorte: alta com bordas nítidas, baixa com imagem lisa ou borrada. */
export function laplacianVariance(gray: ArrayLike<number>, width: number, height: number, rect?: NormRect | null): number {
    const { x0, y0, x1, y1 } = boxOf(width, height, rect)
    let sum = 0
    let sumSq = 0
    let count = 0
    for (let y = Math.max(1, y0); y < Math.min(height - 1, y1); y++) {
        for (let x = Math.max(1, x0); x < Math.min(width - 1, x1); x++) {
            const i = y * width + x
            const value = gray[i - 1]! + gray[i + 1]! + gray[i - width]! + gray[i + width]! - 4 * gray[i]!
            sum += value
            sumSq += value * value
            count++
        }
    }
    if (!count) return 0
    const mean = sum / count
    return sumSq / count - mean * mean
}

export function exposureOf(gray: ArrayLike<number>, width: number, height: number, rect?: NormRect | null): Exposure {
    const { x0, y0, x1, y1 } = boxOf(width, height, rect)
    let sum = 0
    let clipped = 0
    let count = 0
    for (let y = y0; y < y1; y++) {
        for (let x = x0; x < x1; x++) {
            const value = gray[y * width + x]!
            sum += value
            if (value >= 250) clipped++
            count++
        }
    }
    return count ? { mean: sum / count, clipped: clipped / count } : { mean: 0, clipped: 0 }
}

/**
 * Movimento do conteúdo entre dois quadros analisados seguidos: diferença média absoluta dos tons (0–255). Na foto de
 * perto (texto de uma nota comprida deslizando), é o que mostra que a imagem mudou mesmo com a área salva sendo a tela
 * inteira. `null` sem anterior ou com outro tamanho.
 */
export function frameMotion(previous: ArrayLike<number> | null, current: ArrayLike<number>): number | null {
    if (!previous || previous.length !== current.length || !current.length) return null
    let sum = 0
    for (let i = 0; i < current.length; i++) sum += Math.abs(current[i]! - previous[i]!)
    return sum / current.length
}

export const isSharp = (sharpness: number) => sharpness >= SHARPNESS_MIN
export const exposureOk = ({ mean, clipped }: Exposure) => mean >= EXPOSURE_MEAN_MIN && mean <= EXPOSURE_MEAN_MAX && clipped <= EXPOSURE_CLIPPED_MAX
