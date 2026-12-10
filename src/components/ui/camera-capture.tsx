"use client"

import { useEffect, useRef, useState } from "react"
import * as DialogPrimitive from "@radix-ui/react-dialog"
import { Camera, CameraOff, RotateCcw, X } from "lucide-react"
import { Button } from "@/components/ui/button"
import { CameraFocusRing } from "@/components/ui/camera/camera-focus-ring"
import { CameraReticle } from "@/components/ui/camera/camera-reticle"
import { CameraZoomBadge } from "@/components/ui/camera/camera-zoom-badge"
import { captureVideoFrame } from "@/components/ui/camera/capture-frame"
import { useCameraFocus } from "@/components/ui/camera/use-camera-focus"
import { useCameraGestures, type GesturePoint } from "@/components/ui/camera/use-camera-gestures"
import { useCameraStream, type CaptureError } from "@/components/ui/camera/use-camera-stream"
import { useCameraZoom } from "@/components/ui/camera/use-camera-zoom"
import { usePortalContainer } from "@/components/ui/portal-container"
import { CLOSING_STYLE, useReturnFocus } from "@/components/ui/responsive-panel"
import { deviceSensorRotation } from "@/lib/camera"
import { viewPointToFrame, visibleFrameRect } from "@/lib/camera-frame"
import { cn } from "@/lib/utils"

export { PHOTO_JPEG_FALLBACK_QUALITY, PHOTO_JPEG_QUALITY, captureVideoFrame } from "@/components/ui/camera/capture-frame"

/**
 * Câmera própria da foto, em tela cheia como a do celular: sempre a traseira, prévia cobrindo a tela, mira no centro,
 * foco ao tocar, zoom por pinça (duplo toque volta a 1×) e a foto com o enquadramento da tela. Sem câmera possível,
 * quem usa cai no `<input capture>` do aparelho (o botão "Usar câmera do aparelho").
 */

export const CAMERA_CAPTURE_ERROR_MESSAGES: Record<CaptureError, string> = {
    inseguro: "A câmera só funciona em conexão segura (HTTPS).",
    permissao: "Permita o acesso à câmera para tirar a foto.",
    "sem-camera": "Nenhuma câmera encontrada.",
    falha: "Não foi possível abrir a câmera.",
    reproducao: "Não foi possível mostrar a imagem da câmera.",
}

/** Fechar: canto superior direito, compensando a área segura de cima e da direita. */
export const CAMERA_CLOSE_BAR_CLASS = "pointer-events-none absolute right-0 top-0 z-10 pt-[max(0.75rem,env(safe-area-inset-top))] pr-[max(0.75rem,env(safe-area-inset-right))]"
/**
 * Disparo: centralizado embaixo, compensando a área segura de baixo e dos lados. As barras não recebem toques (só os
 * botões): a imagem em volta continua na prévia, para o foco e a pinça.
 */
const CAMERA_SHUTTER_BAR_CLASS =
    "pointer-events-none absolute inset-x-0 bottom-0 z-10 flex justify-center pb-[max(1.5rem,env(safe-area-inset-bottom))] pr-[max(0.75rem,env(safe-area-inset-right))] pl-[max(0.75rem,env(safe-area-inset-left))]"

interface CameraViewProps {
    active: boolean
    maxBytes: number
    onCapture: (file: File) => void
    onClose: () => void
    onFallback: () => void
}

function CameraView({ active, maxBytes, onCapture, onClose, onFallback }: CameraViewProps) {
    const videoRef = useRef<HTMLVideoElement>(null)
    const previewRef = useRef<HTMLDivElement>(null)
    const [capturing, setCapturing] = useState(false)
    const [captureFailed, setCaptureFailed] = useState(false)
    const [ring, setRing] = useState<{ id: number; x: number; y: number } | null>(null)
    const { error, running, track, retry } = useCameraStream(videoRef, active)
    const zoom = useCameraZoom(track)
    const focusAt = useCameraFocus(track)
    // Esta abertura ainda vale? Fechar ou desmontar invalida a foto que ainda estiver sendo codificada.
    const live = useRef(active)
    useEffect(() => {
        live.current = active
        return () => {
            live.current = false
        }
    }, [active])

    const ready = running && !error
    const gestures = useCameraGestures({
        onTap: (point: GesturePoint) => {
            if (!ready) return
            setRing((previous) => ({ id: (previous?.id ?? 0) + 1, x: point.x, y: point.y }))
            const video = videoRef.current
            const shown = video ? viewPointToFrame(point, { videoWidth: video.videoWidth, videoHeight: video.videoHeight, viewWidth: point.width, viewHeight: point.height, digitalZoom: zoom.digitalZoom }) : null
            // Só manda o ponto quando os eixos do sensor são conhecidos; senão, só um novo ciclo do contínuo.
            focusAt(shown && deviceSensorRotation() === 0 ? shown : null)
        },
        onDoubleTap: () => ready && zoom.reset(),
        onPinchStart: () => ready && zoom.start(),
        onPinch: (scale) => ready && zoom.pinch(scale),
        onPinchEnd: () => ready && zoom.end(),
    })

    const shoot = async () => {
        const video = videoRef.current
        if (capturing || !running || !video || video.readyState < 2) return
        setCapturing(true)
        setCaptureFailed(false)
        try {
            const view = previewRef.current?.getBoundingClientRect()
            const crop = visibleFrameRect({ videoWidth: video.videoWidth, videoHeight: video.videoHeight, viewWidth: view?.width ?? 0, viewHeight: view?.height ?? 0, digitalZoom: zoom.digitalZoom })
            const file = await captureVideoFrame(video, maxBytes, crop ?? undefined)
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

    return (
        <>
            <div ref={previewRef} className="absolute inset-0 touch-none select-none overflow-hidden" data-testid="camera-capture-preview" {...gestures}>
                <video
                    ref={videoRef}
                    className="absolute inset-0 h-full w-full origin-center object-cover"
                    style={zoom.digitalZoom > 1 ? { transform: `scale(${zoom.digitalZoom})` } : undefined}
                    playsInline
                    muted
                    autoPlay
                    aria-hidden
                    data-testid="camera-capture-video"
                />
                {ready && <CameraReticle />}
                {ready && ring && <CameraFocusRing key={ring.id} x={ring.x} y={ring.y} />}
            </div>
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
                <p role="alert" className="pointer-events-none absolute inset-x-6 top-[calc(max(0.75rem,env(safe-area-inset-top))+3.75rem)] text-center text-base font-medium drop-shadow-md">
                    Não foi possível tirar a foto. Tente de novo.
                </p>
            )}
            {ready && <CameraZoomBadge factor={zoom.factor} visible={zoom.badge} />}
            <div className={CAMERA_CLOSE_BAR_CLASS} data-testid="camera-capture-close-bar">
                <Button type="button" variant="secondary" size="icon" className={cn("h-11 w-11 rounded-full shadow-md", active && "pointer-events-auto")} aria-label="Fechar câmera" onClick={onClose}>
                    <X className="h-5 w-5" aria-hidden />
                </Button>
            </div>
            <div className={CAMERA_SHUTTER_BAR_CLASS} data-testid="camera-capture-shutter-bar">
                <button
                    type="button"
                    aria-label="Tirar foto"
                    disabled={!running || capturing}
                    onClick={() => void shoot()}
                    className={cn(
                        "h-16 w-16 rounded-full border-4 border-white bg-white/30 shadow-md transition-transform active:scale-95 disabled:opacity-50 motion-reduce:transition-none motion-reduce:active:scale-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-black",
                        // Fechando (fade de saída), os botões herdam o `pointer-events: none` do diálogo.
                        active && "pointer-events-auto",
                    )}
                />
            </div>
            <p className="sr-only" role="status" aria-live="polite">
                {running ? "Câmera pronta" : ""}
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
