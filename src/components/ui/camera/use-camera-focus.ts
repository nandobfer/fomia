"use client"

import { useCallback, useEffect, useRef } from "react"
import { FOCUS_HOLD_MS, applyTrackConstraints, cameraControls, continuousFocusConstraints, focusAtConstraints, type FramePoint } from "@/lib/camera"

/**
 * Foco ao tocar: foca no ponto do quadro quando o track aceita (`pointsOfInterest`) e volta ao contínuo depois de
 * `FOCUS_HOLD_MS`; sem foco por ponto, só pede um novo ciclo do contínuo. Falhas são ignoradas: o anel aparece igual.
 */
export function useCameraFocus(track: MediaStreamTrack | null) {
    const timer = useRef<ReturnType<typeof setTimeout> | null>(null)

    const cancel = () => {
        if (timer.current) clearTimeout(timer.current)
        timer.current = null
    }

    useEffect(() => cancel, [track])

    return useCallback(
        (point: FramePoint | null) => {
            cancel()
            if (!track) return
            const controls = cameraControls(track)
            const continuous = continuousFocusConstraints(controls)
            const atPoint = point ? focusAtConstraints(point, controls) : null
            if (!atPoint) {
                if (continuous) void applyTrackConstraints(track, continuous)
                return
            }
            void applyTrackConstraints(track, atPoint)
            if (continuous) timer.current = setTimeout(() => void applyTrackConstraints(track, continuous), FOCUS_HOLD_MS)
        },
        [track],
    )
}
