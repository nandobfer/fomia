"use client"

import { useEffect, useRef, useState } from "react"
import * as DialogPrimitive from "@radix-ui/react-dialog"
import { X } from "lucide-react"
import { Button } from "@/components/ui/button"
import { CameraErrorOverlay } from "@/components/ui/camera/camera-error"
import { CameraFocusRing } from "@/components/ui/camera/camera-focus-ring"
import { CameraHighlight } from "@/components/ui/camera/camera-highlight"
import { CameraReticle } from "@/components/ui/camera/camera-reticle"
import { CameraShutter } from "@/components/ui/camera/camera-shutter"
import { CameraZoomBadge } from "@/components/ui/camera/camera-zoom-badge"
import { captureVideoFrame } from "@/components/ui/camera/capture-frame"
import { useAutoCapture, useManualDiscreet } from "@/components/ui/camera/use-auto-capture"
import { useCameraFocus } from "@/components/ui/camera/use-camera-focus"
import { useCameraGestures, type GesturePoint } from "@/components/ui/camera/use-camera-gestures"
import { useCameraStream } from "@/components/ui/camera/use-camera-stream"
import { useCameraVision, type VisionFrame } from "@/components/ui/camera/use-camera-vision"
import { useCameraZoom } from "@/components/ui/camera/use-camera-zoom"
import { usePortalContainer } from "@/components/ui/portal-container"
import { CLOSING_STYLE, useReturnFocus } from "@/components/ui/responsive-panel"
import { deviceSensorRotation } from "@/lib/camera"
import { viewPointToFrame, visibleFrameRect } from "@/lib/camera-frame"
import { captureTarget } from "@/lib/camera-vision/crop"
import type { CameraSubject, CameraVisionConfig } from "@/lib/camera-vision/models"
import { cn } from "@/lib/utils"

export { PHOTO_JPEG_FALLBACK_QUALITY, PHOTO_JPEG_QUALITY, captureVideoFrame } from "@/components/ui/camera/capture-frame"
export { CAMERA_CAPTURE_ERROR_MESSAGES } from "@/components/ui/camera/camera-error"

/**
 * Câmera própria da foto, em tela cheia como a do celular: sempre a traseira, mira no centro, foco ao tocar e zoom por
 * pinça. Com `vision`, reconhece no aparelho o objeto sob a mira (produto ou nota), destaca, tira a foto sozinha quando
 * bem enquadrado e salva só o objeto; sem reconhecimento, a foto é o enquadramento da tela. Sem câmera possível, quem
 * usa cai no `<input capture>` do aparelho (o botão "Usar câmera do aparelho").
 */

/** Fechar: canto superior direito, compensando a área segura de cima e da direita. */
export const CAMERA_CLOSE_BAR_CLASS = "pointer-events-none absolute right-0 top-0 z-10 pt-[max(0.75rem,env(safe-area-inset-top))] pr-[max(0.75rem,env(safe-area-inset-right))]"
/**
 * Disparo: centralizado embaixo, compensando a área segura de baixo e dos lados. As barras não recebem toques (só os
 * botões): a imagem em volta continua na prévia, para o foco e a pinça.
 */
const CAMERA_SHUTTER_BAR_CLASS =
    "pointer-events-none absolute inset-x-0 bottom-0 z-10 flex justify-center pb-[max(1.5rem,env(safe-area-inset-bottom))] pr-[max(0.75rem,env(safe-area-inset-right))] pl-[max(0.75rem,env(safe-area-inset-left))]"
/** O disparo manual usa o objeto reconhecido só se a última análise for recente. */
export const MANUAL_REGION_MAX_AGE_MS = 500
const VIBRATION_MS = 30

interface CameraViewProps {
    active: boolean
    maxBytes: number
    subject: CameraSubject
    vision: CameraVisionConfig | null
    onCapture: (file: File) => void
    onClose: () => void
    onFallback: () => void
}

function CameraView({ active, maxBytes, subject, vision, onCapture, onClose, onFallback }: CameraViewProps) {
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
    // Durante a pinça (e logo depois), o quadro muda de escala: nada de reconhecimento nem disparo.
    const pinching = zoom.badge
    const recognition = useCameraVision({ videoRef, previewRef, model: vision?.model ?? null, active: ready, paused: capturing || pinching, withQuad: subject === "nota", digitalZoom: zoom.digitalZoom })
    const frame = ready && !pinching ? recognition.frame : null
    const region = frame?.observation.region ?? null
    const recognizing = recognition.status === "pronto" && ready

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

    /** Foto: o objeto do quadro analisado (automático, ou manual com análise recente) ou a área visível. */
    const shoot = async (analyzed?: VisionFrame | null) => {
        const video = videoRef.current
        if (capturing || !running || !video || video.readyState < 2) return
        setCapturing(true)
        setCaptureFailed(false)
        try {
            // Manual: o quadro analisado só vale se reconheceu um objeto; sem objeto, a foto é o vídeo de agora.
            const recent = analyzed ?? (frame?.observation.region && performance.now() - frame.at <= MANUAL_REGION_MAX_AGE_MS ? frame : null)
            const view = previewRef.current?.getBoundingClientRect()
            const visible = recent?.visible ?? visibleFrameRect({ videoWidth: video.videoWidth, videoHeight: video.videoHeight, viewWidth: view?.width ?? 0, viewHeight: view?.height ?? 0, digitalZoom: zoom.digitalZoom })
            const target = visible ? captureTarget(recent?.observation.region ?? null, visible, subject) : null
            // Com análise, a foto sai do mesmo quadro analisado (o recorte vale para ele, não para o vídeo de agora).
            const file = await captureVideoFrame(video, maxBytes, target?.crop, target?.quad, recent ? { image: recent.source, x: recent.visible.x, y: recent.visible.y } : null)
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

    const auto = useAutoCapture({
        frame,
        // Pinça (e o ajuste do zoom logo depois) suspende o automático: cancela a contagem e só volta com quadros da nova escala.
        enabled: recognizing && !capturing && !pinching,
        onFire: (analyzed) => {
            navigator.vibrate?.(VIBRATION_MS)
            void shoot(analyzed)
        },
    })
    const discreet = useManualDiscreet(recognizing, Boolean(region))
    const announcement = !running ? "" : auto.holding ? "Foto em instantes" : region ? (subject === "nota" ? "Nota reconhecida" : "Produto reconhecido") : "Câmera pronta"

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
                {frame?.highlight && <CameraHighlight rect={frame.highlight} />}
                {ready && <CameraReticle />}
                {ready && ring && <CameraFocusRing key={ring.id} x={ring.x} y={ring.y} />}
            </div>
            {error && <CameraErrorOverlay error={error} onRetry={retry} onFallback={onFallback} />}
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
                <CameraShutter active={active} disabled={!running || capturing} discreet={discreet} holding={auto.holding && !capturing} holdKey={auto.holdKey} preparing={ready && recognition.status === "carregando"} onShoot={() => void shoot()} />
            </div>
            <p className="sr-only" role="status" aria-live="polite">
                {announcement}
            </p>
        </>
    )
}

interface CameraCaptureProps {
    open: boolean
    /** Nome da seção ("Embalagens", "Nota fiscal"): título do diálogo para leitor de tela. */
    label: string
    maxBytes: number
    /** O que a foto mostra: a nota tenta os 4 cantos para endireitar. */
    subject?: CameraSubject
    /** Reconhecimento no aparelho; sem ele (`null`), a câmera da FOM-7: manual e área visível. */
    vision?: CameraVisionConfig | null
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

export function CameraCapture({ open, label, maxBytes, subject = "produto", vision = null, onCapture, onClose, onFallback, returnFocus }: CameraCaptureProps) {
    const container = usePortalContainer()
    const content = useRef<HTMLDivElement>(null)
    const onCloseAutoFocus = useReturnFocus(open, returnFocus)
    const description = vision ? `Aponte a mira para ${subject === "nota" ? "a nota" : "o produto"}: a foto sai sozinha quando estiver bem enquadrado, ou toque em Tirar foto.` : "Aponte a câmera e toque em Tirar foto."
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
                    <DialogPrimitive.Description className="sr-only">{description}</DialogPrimitive.Description>
                    <CameraView active={open} maxBytes={maxBytes} subject={subject} vision={vision} onCapture={onCapture} onClose={onClose} onFallback={onFallback} />
                </DialogPrimitive.Content>
            </DialogPrimitive.Portal>
        </DialogPrimitive.Root>
    )
}
