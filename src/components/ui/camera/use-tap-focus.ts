"use client"

import { useState, type RefObject } from "react"
import { CENTER_POINT, deviceSensorRotation, sensorPointOf } from "@/lib/camera"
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
 * reinicia a busca de foco, sem ponto. `settle` vai no início da pinça. O anel pertence ao track em que foi tocado:
 * com outro track (câmera parada e reaberta), ele não reaparece sem toque novo. `refocus` reinicia a busca de foco no
 * ponto dado (o centro da mira) sem anel: é o refoco automático do leitor quando a imagem continua borrada.
 */
export function useTapToFocus({ videoRef, track, digitalZoom }: TapToFocusOptions) {
    const [touched, setTouched] = useState<{ id: number; x: number; y: number; track: MediaStreamTrack | null } | null>(null)
    const ring = touched && touched.track === track ? touched : null
    const { focusAt, settle, busy } = useCameraFocus(track)

    /** Ponto da prévia → quadro → eixos do sensor; `null` sem quadro ou sem rotação conhecida. */
    const sensorPoint = (point: GesturePoint) => {
        const video = videoRef.current
        const shown = video ? viewPointToFrame(point, { videoWidth: video.videoWidth, videoHeight: video.videoHeight, viewWidth: point.width, viewHeight: point.height, digitalZoom }) : null
        const rotation = deviceSensorRotation()
        return shown && rotation !== null ? sensorPointOf(shown, rotation) : null
    }

    const onTap = (point: GesturePoint) => {
        setTouched((previous) => ({ id: (previous?.id ?? 0) + 1, x: point.x, y: point.y, track }))
        focusAt(sensorPoint(point))
    }

    /**
     * Refoco sem anel no ponto da prévia (o centro da mira, pelo mesmo caminho do toque); sem ponto, no centro do
     * quadro, que é o mesmo em qualquer rotação. Sem rotação conhecida, só reinicia a busca, sem ponto.
     */
    const refocus = (point: GesturePoint | null = null) => focusAt(point ? sensorPoint(point) : deviceSensorRotation() === null ? null : { ...CENTER_POINT })

    return { ring, onTap, settle, refocus, busy }
}
