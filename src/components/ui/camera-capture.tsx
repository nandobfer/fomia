"use client"

import { useEffect, useRef, useState, type RefObject } from "react"
import * as DialogPrimitive from "@radix-ui/react-dialog"
import { Camera, CameraOff, RotateCcw, SwitchCamera, X } from "lucide-react"
import { Button } from "@/components/ui/button"
import { usePortalContainer } from "@/components/ui/portal-container"
import { CLOSING_STYLE, useReturnFocus } from "@/components/ui/responsive-panel"
import { cameraErrorOf, countVideoInputs, openCameraStream, type CameraError, type CameraFacing } from "@/lib/camera"
import { cn } from "@/lib/utils"

/**
 * Câmera própria da foto, em tela cheia: abre **sempre na traseira**, permite alternar para a frontal e tira a foto do
 * quadro exibido. A lente vive dentro do conteúdo do diálogo, que só existe aberto: fechar e reabrir começa na traseira
 * de novo. Sem câmera possível, quem usa cai no `<input capture>` do aparelho (o botão "Usar câmera do aparelho").
 */

/** Erro da câmera ou da prévia (`reproducao`: o stream abriu, mas o vídeo não reproduz). */
type CaptureError = CameraError | "reproducao"

export const CAMERA_CAPTURE_ERROR_MESSAGES: Record<CaptureError, string> = {
    inseguro: "A câmera só funciona em conexão segura (HTTPS).",
    permissao: "Permita o acesso à câmera para tirar a foto.",
    "sem-camera": "Nenhuma câmera encontrada.",
    falha: "Não foi possível abrir a câmera.",
    reproducao: "Não foi possível mostrar a imagem da câmera.",
}

/** Qualidade do JPEG e a segunda tentativa quando a primeira passa do limite. */
export const PHOTO_JPEG_QUALITY = 0.9
export const PHOTO_JPEG_FALLBACK_QUALITY = 0.75

const toJpeg = (canvas: HTMLCanvasElement, quality: number) => new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", quality))

/** Foto do quadro atual do vídeo (sem espelhar), em JPEG; refeita com qualidade menor se passar de `maxBytes`. */
export async function captureVideoFrame(video: HTMLVideoElement, maxBytes: number): Promise<File | null> {
    const width = video.videoWidth
    const height = video.videoHeight
    if (!width || !height) return null
    const canvas = document.createElement("canvas")
    canvas.width = width
    canvas.height = height
    const context = canvas.getContext("2d")
    if (!context) return null
    context.drawImage(video, 0, 0, width, height)
    let blob = await toJpeg(canvas, PHOTO_JPEG_QUALITY)
    if (blob && blob.size > maxBytes) blob = (await toJpeg(canvas, PHOTO_JPEG_FALLBACK_QUALITY)) ?? blob
    if (!blob) return null
    return new File([blob], `camera-${Date.now()}.jpg`, { type: "image/jpeg", lastModified: Date.now() })
}

/** Stream da lente pedida: para os tracks ao trocar de lente, ao desmontar, com `active=false` e com a aba oculta. */
function useCameraStream(videoRef: RefObject<HTMLVideoElement | null>, facing: CameraFacing, active: boolean) {
    const [error, setError] = useState<CaptureError | null>(null)
    const [running, setRunning] = useState(false)
    const [cameras, setCameras] = useState(0)
    const [attempt, setAttempt] = useState(0)
    const [visible, setVisible] = useState(() => typeof document === "undefined" || document.visibilityState !== "hidden")

    useEffect(() => {
        const update = () => setVisible(document.visibilityState !== "hidden")
        const hide = () => setVisible(false)
        document.addEventListener("visibilitychange", update)
        window.addEventListener("pagehide", hide)
        window.addEventListener("pageshow", update)
        return () => {
            document.removeEventListener("visibilitychange", update)
            window.removeEventListener("pagehide", hide)
            window.removeEventListener("pageshow", update)
        }
    }, [])

    useEffect(() => {
        if (!active || !visible) return
        let stopped = false
        let stream: MediaStream | null = null
        const video = videoRef.current
        // Só com um quadro na prévia o disparo fica habilitado.
        const markReady = () => {
            if (stopped) return
            setError(null)
            setRunning(true)
        }
        const release = () => {
            stream?.getTracks().forEach((track) => track.stop())
            if (video && stream && video.srcObject === stream) video.srcObject = null
        }
        void (async () => {
            try {
                const opened = await openCameraStream(facing, () => !stopped)
                // Resposta atrasada (lente trocada, diálogo fechado, aba oculta): descarta sem exibir.
                if (stopped) {
                    opened.getTracks().forEach((track) => track.stop())
                    return
                }
                stream = opened
                if (!video) return
                video.srcObject = opened
                try {
                    await video.play()
                } catch {
                    // WebView que entrega o stream mas não reproduz inline: tela preta sem foto possível.
                    if (stopped) return
                    release()
                    setError("reproducao")
                    return
                }
                if (stopped) return
                if (video.readyState >= 2) markReady()
                else video.addEventListener("loadeddata", markReady, { once: true })
                const count = await countVideoInputs()
                if (!stopped) setCameras(count)
            } catch (failure) {
                if (!stopped) setError(cameraErrorOf(failure))
            }
        })()
        return () => {
            stopped = true
            video?.removeEventListener("loadeddata", markReady)
            // Para antes de abrir a outra lente: muitos aparelhos não abrem duas câmeras ao mesmo tempo.
            release()
            setRunning(false)
        }
    }, [active, visible, facing, attempt, videoRef])

    const retry = () => {
        setError(null)
        setAttempt((current) => current + 1)
    }

    return { error, running: running && active && visible, cameras, retry }
}

interface CameraViewProps {
    active: boolean
    maxBytes: number
    onCapture: (file: File) => void
    onClose: () => void
    onFallback: () => void
}

function CameraView({ active, maxBytes, onCapture, onClose, onFallback }: CameraViewProps) {
    const videoRef = useRef<HTMLVideoElement>(null)
    const [facing, setFacing] = useState<CameraFacing>("environment")
    const [capturing, setCapturing] = useState(false)
    const [captureFailed, setCaptureFailed] = useState(false)
    const { error, running, cameras, retry } = useCameraStream(videoRef, facing, active)
    // Esta abertura ainda vale? Fechar ou desmontar invalida a foto que ainda estiver sendo codificada.
    const live = useRef(active)
    useEffect(() => {
        live.current = active
        return () => {
            live.current = false
        }
    }, [active])

    const shoot = async () => {
        const video = videoRef.current
        if (capturing || !running || !video || video.readyState < 2) return
        setCapturing(true)
        setCaptureFailed(false)
        try {
            const file = await captureVideoFrame(video, maxBytes)
            if (!live.current) return
            if (!file) {
                setCaptureFailed(true)
                return
            }
            onCapture(file)
        } catch {
            if (live.current) setCaptureFailed(true)
        } finally {
            if (live.current) setCapturing(false)
        }
    }

    const front = facing === "user"
    return (
        <>
            <video ref={videoRef} className="absolute inset-0 h-full w-full object-contain" playsInline muted autoPlay aria-hidden data-testid="camera-capture-video" />
            {error && (
                <div className="absolute inset-0 flex flex-col items-center justify-center gap-4 bg-black/70 px-6 text-center" data-testid="camera-capture-error">
                    <CameraOff className="h-10 w-10" aria-hidden />
                    <p role="alert" className="max-w-xs text-base font-medium drop-shadow-md">
                        {CAMERA_CAPTURE_ERROR_MESSAGES[error]}
                    </p>
                    <div className="flex flex-wrap justify-center gap-2">
                        <Button type="button" variant="secondary" className="h-11 gap-2 shadow-md" onClick={retry}>
                            <RotateCcw className="h-4 w-4" aria-hidden />
                            Tentar novamente
                        </Button>
                        <Button type="button" variant="secondary" className="h-11 gap-2 shadow-md" onClick={onFallback}>
                            <Camera className="h-4 w-4" aria-hidden />
                            Usar câmera do aparelho
                        </Button>
                    </div>
                </div>
            )}
            {captureFailed && !error && (
                <p role="alert" className="absolute inset-x-6 top-[max(1rem,env(safe-area-inset-top))] text-center text-base font-medium drop-shadow-md">
                    Não foi possível tirar a foto. Tente de novo.
                </p>
            )}
            <div className="absolute inset-x-0 bottom-0 z-10 grid grid-cols-3 items-center pb-[max(1.5rem,env(safe-area-inset-bottom))] pr-[max(0.75rem,env(safe-area-inset-right))] pl-[max(0.75rem,env(safe-area-inset-left))]">
                <div className="flex justify-start">
                    <Button type="button" variant="secondary" size="icon" className="h-11 w-11 rounded-full shadow-md" aria-label="Fechar câmera" onClick={onClose}>
                        <X className="h-5 w-5" aria-hidden />
                    </Button>
                </div>
                <div className="flex justify-center">
                    <button
                        type="button"
                        aria-label="Tirar foto"
                        disabled={!running || capturing}
                        onClick={() => void shoot()}
                        className="h-16 w-16 rounded-full border-4 border-white bg-white/30 shadow-md transition-transform active:scale-95 disabled:opacity-50 motion-reduce:transition-none motion-reduce:active:scale-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-black"
                    />
                </div>
                <div className="flex justify-end">
                    {cameras >= 2 && (
                        <Button
                            type="button"
                            variant="secondary"
                            size="icon"
                            className="h-11 w-11 rounded-full shadow-md"
                            aria-label={front ? "Usar câmera traseira" : "Usar câmera frontal"}
                            disabled={capturing}
                            onClick={() => setFacing(front ? "environment" : "user")}
                        >
                            <SwitchCamera className="h-5 w-5" aria-hidden />
                        </Button>
                    )}
                </div>
            </div>
            <p className="sr-only" role="status" aria-live="polite">
                {running ? (front ? "Câmera frontal" : "Câmera traseira") : ""}
            </p>
        </>
    )
}

interface CameraCaptureProps {
    open: boolean
    /** Nome da seção ("Embalagens", "Nota fiscal"): título do diálogo para leitor de tela. */
    label: string
    maxBytes: number
    onCapture: (file: File) => void
    onClose: () => void
    /** Erro na câmera própria: fecha e abre a câmera do aparelho (`<input capture>`). */
    onFallback: () => void
    /**
     * Quem recebe o foco ao fechar: aberto por estado (sem `Dialog.Trigger`), o Radix não sabe quem o abriu. Sem ela,
     * volta ao elemento focado na abertura, se ainda estiver na página.
     */
    returnFocus?: () => HTMLElement | null
}

export function CameraCapture({ open, label, maxBytes, onCapture, onClose, onFallback, returnFocus }: CameraCaptureProps) {
    const container = usePortalContainer()
    const content = useRef<HTMLDivElement>(null)
    const onCloseAutoFocus = useReturnFocus(open, returnFocus)
    return (
        <DialogPrimitive.Root open={open} onOpenChange={(next) => !next && onClose()}>
            <DialogPrimitive.Portal container={container}>
                <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-black data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=closed]:pointer-events-none motion-reduce:animate-none" style={open ? undefined : CLOSING_STYLE} />
                <DialogPrimitive.Content
                    ref={content}
                    className={cn("fixed inset-0 z-50 h-dvh w-full overflow-hidden bg-black text-white focus:outline-none", "duration-200 data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=closed]:pointer-events-none motion-reduce:animate-none")}
                    // Saindo (fade), a camada não intercepta o primeiro toque na tela de origem.
                    style={open ? undefined : CLOSING_STYLE}
                    data-testid="camera-capture"
                    onCloseAutoFocus={onCloseAutoFocus}
                    onOpenAutoFocus={(event) => {
                        // O botão de disparo nasce desabilitado: o foco inicial fica no próprio diálogo.
                        event.preventDefault()
                        content.current?.focus()
                    }}
                >
                    <DialogPrimitive.Title className="sr-only">{`${label}: Câmera`}</DialogPrimitive.Title>
                    <DialogPrimitive.Description className="sr-only">Aponte a câmera e toque em Tirar foto.</DialogPrimitive.Description>
                    <CameraView active={open} maxBytes={maxBytes} onCapture={onCapture} onClose={onClose} onFallback={onFallback} />
                </DialogPrimitive.Content>
            </DialogPrimitive.Portal>
        </DialogPrimitive.Root>
    )
}
