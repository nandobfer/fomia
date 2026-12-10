import type { FrameRect } from "@/lib/camera-frame"
import type { CameraSubject } from "./models"
import type { PixelPoint } from "./perspective"
import type { NormRect, Quad, VisionRegion } from "./region"

/**
 * Do objeto reconhecido (normalizado na área visível) para o recorte da foto em pixels do quadro em resolução cheia.
 */

/** Margem em volta do objeto, fração de cada lado do retângulo. */
export const CROP_MARGIN = 0.06
/** Na nota endireitada, a margem é menor: os cantos já são os do papel. */
export const QUAD_MARGIN = 0.02

/** Retângulo com margem, limitado à área visível (0–1). */
export function expandRect(rect: NormRect, margin = CROP_MARGIN): NormRect {
    const x0 = Math.max(0, rect.x - rect.width * margin)
    const y0 = Math.max(0, rect.y - rect.height * margin)
    const x1 = Math.min(1, rect.x + rect.width * (1 + margin))
    const y1 = Math.min(1, rect.y + rect.height * (1 + margin))
    return { x: x0, y: y0, width: x1 - x0, height: y1 - y0 }
}

/** Ponto normalizado da área visível → pixel do quadro. */
export const normToFrame = (point: { x: number; y: number }, visible: FrameRect): PixelPoint => ({ x: visible.x + point.x * visible.width, y: visible.y + point.y * visible.height })

export function rectToFrame(rect: NormRect, visible: FrameRect): FrameRect {
    return { x: visible.x + rect.x * visible.width, y: visible.y + rect.y * visible.height, width: rect.width * visible.width, height: rect.height * visible.height }
}

/** Cantos afastados do centro pela margem, limitados à área visível. */
export function expandQuad(quad: Quad, margin = QUAD_MARGIN): Quad {
    const cx = quad.reduce((sum, point) => sum + point.x, 0) / 4
    const cy = quad.reduce((sum, point) => sum + point.y, 0) / 4
    const clamp = (value: number) => Math.min(1, Math.max(0, value))
    return quad.map((point) => ({ x: clamp(cx + (point.x - cx) * (1 + 2 * margin)), y: clamp(cy + (point.y - cy) * (1 + 2 * margin)) })) as unknown as Quad
}

export interface CaptureTarget {
    /** Parte do quadro desenhada (pixels nativos). */
    crop: FrameRect
    /** Cantos da nota em pixels do quadro, para endireitar; `null` = recorte retangular. */
    quad: readonly [PixelPoint, PixelPoint, PixelPoint, PixelPoint] | null
}

/**
 * O que a foto salva: sem objeto ou de perto, a área visível; com objeto, o retângulo com margem; na nota com os 4
 * cantos, o quadrilátero (com o retângulo que o envolve como área desenhada).
 */
export function captureTarget(region: VisionRegion | null, visible: FrameRect, subject: CameraSubject): CaptureTarget {
    if (!region || region.closeUp) return { crop: visible, quad: null }
    if (subject === "nota" && region.quad) {
        const corners = expandQuad(region.quad).map((point) => normToFrame(point, visible)) as [PixelPoint, PixelPoint, PixelPoint, PixelPoint]
        const x0 = Math.floor(Math.min(...corners.map((point) => point.x)))
        const y0 = Math.floor(Math.min(...corners.map((point) => point.y)))
        const x1 = Math.ceil(Math.max(...corners.map((point) => point.x)))
        const y1 = Math.ceil(Math.max(...corners.map((point) => point.y)))
        return { crop: { x: x0, y: y0, width: x1 - x0, height: y1 - y0 }, quad: corners }
    }
    return { crop: rectToFrame(expandRect(region.rect), visible), quad: null }
}
