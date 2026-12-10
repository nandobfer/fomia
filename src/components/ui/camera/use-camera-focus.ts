"use client"

import { useCallback, useEffect, useRef } from "react"
import {
    FOCUS_HOLD_MS,
    applyTrackConstraints,
    cameraControls,
    continuousFocusConstraints,
    defaultFocusRegionConstraints,
    focusAtConstraints,
    type FramePoint,
} from "@/lib/camera"

/**
 * Foco ao tocar: com foco por ponto (`pointsOfInterest`) e o ponto nos eixos do sensor, o contínuo passa a medir no
 * ponto tocado (o `single-shot` só sem contínuo) e, depois de `FOCUS_HOLD_MS`, volta à região padrão (centro). Sem foco
 * por ponto ou sem ponto confiável (`null`), só pede um novo ciclo do contínuo. Falhas são ignoradas: o anel aparece
 * igual. O temporizador para a cada toque, ao trocar de track e ao desmontar.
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
            const atPoint = point ? focusAtConstraints(point, controls) : null
            if (!atPoint) {
                const cycle = continuousFocusConstraints(controls)
                if (cycle) void applyTrackConstraints(track, cycle)
                return
            }
            void applyTrackConstraints(track, atPoint)
            const restore = defaultFocusRegionConstraints(controls)
            if (restore) timer.current = setTimeout(() => void applyTrackConstraints(track, restore), FOCUS_HOLD_MS)
        },
        [track],
    )
}
