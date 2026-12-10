import type { FrameRect } from "@/lib/camera-frame"

/** Qualidade do JPEG e a segunda tentativa quando a primeira passa do limite. */
export const PHOTO_JPEG_QUALITY = 0.9
export const PHOTO_JPEG_FALLBACK_QUALITY = 0.75

const toJpeg = (canvas: HTMLCanvasElement, quality: number) => new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", quality))

/**
 * Foto do quadro atual do vídeo (sem espelhar), em JPEG; refeita com qualidade menor se passar de `maxBytes`. Com
 * `crop`, só a parte visível na tela, em pixels nativos do quadro (sem ampliar): a foto é o enquadramento da prévia.
 */
export async function captureVideoFrame(video: HTMLVideoElement, maxBytes: number, crop?: FrameRect): Promise<File | null> {
    if (!video.videoWidth || !video.videoHeight) return null
    const sx = Math.round(crop?.x ?? 0)
    const sy = Math.round(crop?.y ?? 0)
    const width = Math.max(1, Math.min(video.videoWidth - sx, Math.round(crop?.width ?? video.videoWidth)))
    const height = Math.max(1, Math.min(video.videoHeight - sy, Math.round(crop?.height ?? video.videoHeight)))
    const canvas = document.createElement("canvas")
    canvas.width = width
    canvas.height = height
    const context = canvas.getContext("2d")
    if (!context) return null
    context.drawImage(video, sx, sy, width, height, 0, 0, width, height)
    let blob = await toJpeg(canvas, PHOTO_JPEG_QUALITY)
    if (blob && blob.size > maxBytes) blob = (await toJpeg(canvas, PHOTO_JPEG_FALLBACK_QUALITY)) ?? blob
    if (!blob) return null
    return new File([blob], `camera-${Date.now()}.jpg`, { type: "image/jpeg", lastModified: Date.now() })
}
