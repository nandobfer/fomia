"use client"

import { useState, type RefObject } from "react"
import { deviceSensorRotation, sensorPointOf } from "@/lib/camera"
import { viewPointToFrame } from "@/lib/camera-frame"
import { useCameraFocus } from "./use-camera-focus"
import type { GesturePoint } from "./use-camera-gestures"

interface TapToFocusOptions {
    videoRef: RefObject<HTMLVideoElement | null>
    track: MediaStreamTrack | null
    /** Zoom digital da prévia: o ponto tocado é convertido para o quadro sem ele. */
    digitalZoom: number
}

/**
 * Foco ao tocar da prévia (foto e leitor): o anel no ponto tocado e o foco no mesmo ponto, convertido da tela para o
 * quadro (`viewPointToFrame`) e do quadro para os eixos do sensor (`sensorPointOf`). Sem rotação conhecida, o toque só
 * reinicia a busca de foco, sem ponto. `settle` vai no início da pinça.
 */
export function useTapToFocus({ videoRef, track, digitalZoom }: TapToFocusOptions) {
    const [ring, setRing] = useState<{ id: number; x: number; y: number } | null>(null)
    const { focusAt, settle } = useCameraFocus(track)

    const onTap = (point: GesturePoint) => {
        setRing((previous) => ({ id: (previous?.id ?? 0) + 1, x: point.x, y: point.y }))
        const video = videoRef.current
        const shown = video ? viewPointToFrame(point, { videoWidth: video.videoWidth, videoHeight: video.videoHeight, viewWidth: point.width, viewHeight: point.height, digitalZoom }) : null
        const rotation = deviceSensorRotation()
        focusAt(shown && rotation !== null ? sensorPointOf(shown, rotation) : null)
    }

    return { ring, onTap, settle }
}
