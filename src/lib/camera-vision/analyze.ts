import type { Observation } from "./framing"
import { exposureOf, laplacianVariance, toGray } from "./quality"
import { regionFromMask } from "./region"

/**
 * Uma observação a partir da máscara do segmentador e dos pixels do mesmo quadro reduzido: a região sob a mira e a
 * nitidez/exposição medidas no recorte dela (sem objeto, no quadro inteiro). Roda no worker.
 */
export function analyzeFrame(input: { mask: ArrayLike<number>; maskWidth: number; maskHeight: number; rgba: ArrayLike<number>; width: number; height: number; withQuad: boolean }): Observation {
    const region = regionFromMask(input.mask, input.maskWidth, input.maskHeight, input.withQuad)
    const gray = toGray(input.rgba, input.width, input.height)
    const rect = region && !region.closeUp ? region.rect : null
    return { region, sharpness: laplacianVariance(gray, input.width, input.height, rect), exposure: exposureOf(gray, input.width, input.height, rect) }
}
