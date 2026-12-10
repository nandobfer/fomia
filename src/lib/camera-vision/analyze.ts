import type { Observation } from "./framing"
import { exposureOf, frameMotion, laplacianVariance, toGray } from "./quality"
import { regionFromMask } from "./region"

/**
 * Uma observação a partir da máscara do segmentador e dos pixels do mesmo quadro reduzido: a região sob a mira, a
 * nitidez/exposição medidas no recorte dela (sem objeto, no quadro inteiro) e o movimento do conteúdo em relação ao
 * quadro anterior (`previousGray`). Devolve também os tons de cinza, para a próxima comparação. Roda no worker.
 */
export function analyzeFrame(input: { mask: ArrayLike<number>; maskWidth: number; maskHeight: number; rgba: ArrayLike<number>; width: number; height: number; withQuad: boolean; previousGray?: Float32Array | null }): { observation: Observation; gray: Float32Array } {
    const region = regionFromMask(input.mask, input.maskWidth, input.maskHeight, input.withQuad)
    const gray = toGray(input.rgba, input.width, input.height)
    const rect = region && !region.closeUp ? region.rect : null
    return {
        observation: { region, sharpness: laplacianVariance(gray, input.width, input.height, rect), exposure: exposureOf(gray, input.width, input.height, rect), motion: frameMotion(input.previousGray ?? null, gray, input.width) },
        gray,
    }
}
