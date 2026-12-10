import type { FramePoint } from "@/lib/camera"

/**
 * Geometria da prévia da câmera: o `<video>` cobre a tela (`object-cover`, centralizado) e o zoom digital amplia em
 * torno do centro. Daqui saem o recorte da foto (a foto é o que está na tela) e o ponto do quadro tocado (foco).
 * O zoom do sensor já chega ampliado no próprio quadro: com ele, `digitalZoom` é 1.
 */

/** Zoom digital máximo (sem zoom do sensor). */
export const DIGITAL_ZOOM_MAX = 4

/** Retângulo em pixels do quadro do vídeo. */
export interface FrameRect {
    x: number
    y: number
    width: number
    height: number
}

export interface FrameGeometry {
    videoWidth: number
    videoHeight: number
    /** Tamanho da prévia na tela; sem medida (0), vale o quadro inteiro. */
    viewWidth: number
    viewHeight: number
    digitalZoom?: number
}

/** Parte do quadro visível na prévia; `null` sem quadro. */
export function visibleFrameRect({ videoWidth, videoHeight, viewWidth, viewHeight, digitalZoom = 1 }: FrameGeometry): FrameRect | null {
    if (!(videoWidth > 0) || !(videoHeight > 0)) return null
    let width = videoWidth
    let height = videoHeight
    if (viewWidth > 0 && viewHeight > 0) {
        const scale = Math.max(viewWidth / videoWidth, viewHeight / videoHeight)
        width = Math.min(videoWidth, viewWidth / scale)
        height = Math.min(videoHeight, viewHeight / scale)
    }
    const zoom = Math.max(1, digitalZoom)
    width /= zoom
    height /= zoom
    return { x: (videoWidth - width) / 2, y: (videoHeight - height) / 2, width, height }
}

/** O centro de `box` (px do quadro) está dentro do retângulo visível. */
export function frameRectContainsCenter(rect: FrameRect, box: FrameRect): boolean {
    const cx = box.x + box.width / 2
    const cy = box.y + box.height / 2
    return cx >= rect.x && cx <= rect.x + rect.width && cy >= rect.y && cy <= rect.y + rect.height
}

const unit = (value: number) => Math.min(1, Math.max(0, value))

/** Ponto tocado na prévia (px, relativo a ela) → ponto do quadro (0–1); `null` sem quadro. */
export function viewPointToFrame(point: FramePoint, geometry: FrameGeometry): FramePoint | null {
    const rect = visibleFrameRect(geometry)
    if (!rect) return null
    const fx = geometry.viewWidth > 0 ? point.x / geometry.viewWidth : 0.5
    const fy = geometry.viewHeight > 0 ? point.y / geometry.viewHeight : 0.5
    return {
        x: unit((rect.x + unit(fx) * rect.width) / geometry.videoWidth),
        y: unit((rect.y + unit(fy) * rect.height) / geometry.videoHeight),
    }
}
