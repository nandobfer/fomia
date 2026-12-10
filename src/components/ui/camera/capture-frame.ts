import type { FrameRect } from "@/lib/camera-frame"
import { warpPerspective, warpSize, type PixelPoint } from "@/lib/camera-vision/perspective"

/** Qualidade do JPEG e a segunda tentativa quando a primeira passa do limite. */
export const PHOTO_JPEG_QUALITY = 0.9
export const PHOTO_JPEG_FALLBACK_QUALITY = 0.75

type Corners = readonly [PixelPoint, PixelPoint, PixelPoint, PixelPoint]

const toJpeg = (canvas: HTMLCanvasElement, quality: number) => new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", quality))

/**
 * Foto do quadro atual do vídeo (sem espelhar), em JPEG; refeita com qualidade menor se passar de `maxBytes`. Com
 * `crop`, só essa parte do quadro (a área visível na tela ou o objeto reconhecido com margem), em pixels nativos (sem
 * ampliar). Com `quad` (cantos da nota em pixels do quadro, dentro de `crop`), a foto sai endireitada. Com `from`, a
 * foto sai desse quadro já copiado (o que foi analisado: a área visível em resolução cheia, com a origem em `x`/`y`
 * do quadro), e não do vídeo ao vivo; as coordenadas continuam as do quadro inteiro.
 */
export async function captureVideoFrame(video: HTMLVideoElement, maxBytes: number, crop?: FrameRect, quad?: Corners | null, from?: { image: ImageBitmap; x: number; y: number } | null): Promise<File | null> {
    if (!video.videoWidth || !video.videoHeight) return null
    const ox = from ? Math.round(from.x) : 0
    const oy = from ? Math.round(from.y) : 0
    const right = from ? ox + from.image.width : video.videoWidth
    const bottom = from ? oy + from.image.height : video.videoHeight
    const sx = Math.max(ox, Math.round(crop?.x ?? ox))
    const sy = Math.max(oy, Math.round(crop?.y ?? oy))
    const width = Math.max(1, Math.min(right - sx, Math.round(crop?.width ?? right - ox)))
    const height = Math.max(1, Math.min(bottom - sy, Math.round(crop?.height ?? bottom - oy)))
    const canvas = document.createElement("canvas")
    canvas.width = width
    canvas.height = height
    const context = canvas.getContext("2d")
    if (!context) return null
    // Desenho síncrono: o quadro de origem (`from`) pode ser fechado logo depois, quando chegar outra análise.
    if (from) context.drawImage(from.image, sx - ox, sy - oy, width, height, 0, 0, width, height)
    else context.drawImage(video, sx, sy, width, height, 0, 0, width, height)
    const output = (quad && straighten(context, width, height, quad, sx, sy)) || canvas
    let blob = await toJpeg(output, PHOTO_JPEG_QUALITY)
    if (blob && blob.size > maxBytes) blob = (await toJpeg(output, PHOTO_JPEG_FALLBACK_QUALITY)) ?? blob
    if (!blob) return null
    return new File([blob], `camera-${Date.now()}.jpg`, { type: "image/jpeg", lastModified: Date.now() })
}

/** Nota endireitada num canvas novo; `null` (fica o recorte retangular) se algo faltar no navegador. */
function straighten(context: CanvasRenderingContext2D, width: number, height: number, quad: Corners, sx: number, sy: number): HTMLCanvasElement | null {
    try {
        const local = quad.map((point) => ({ x: point.x - sx, y: point.y - sy })) as unknown as Corners
        const size = warpSize(local)
        const pixels = context.getImageData(0, 0, width, height)
        const warped = warpPerspective({ data: pixels.data, width, height }, local, size.width, size.height)
        if (!warped) return null
        const canvas = document.createElement("canvas")
        canvas.width = size.width
        canvas.height = size.height
        const target = canvas.getContext("2d")
        if (!target) return null
        const image = target.createImageData(size.width, size.height)
        image.data.set(warped.data)
        target.putImageData(image, 0, 0)
        return canvas
    } catch {
        return null
    }
}
