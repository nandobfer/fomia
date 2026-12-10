"use client"

import { useCallback } from "react"
import { applyTrackConstraints, cameraControls, continuousFocusConstraints, focusAtConstraints, type FramePoint } from "@/lib/camera"

/**
 * Foco ao tocar: com foco por ponto (`pointsOfInterest`), o contínuo passa a medir no ponto tocado (o `single-shot` só
 * sem contínuo); sem foco por ponto, só pede um novo ciclo do contínuo. Falhas são ignoradas: o anel aparece igual.
 * O ponto chega nos eixos do sensor.
 */
export function useCameraFocus(track: MediaStreamTrack | null) {
    return useCallback(
        (point: FramePoint | null) => {
            if (!track) return
            const controls = cameraControls(track)
            const constraints = (point ? focusAtConstraints(point, controls) : null) ?? continuousFocusConstraints(controls)
            if (constraints) void applyTrackConstraints(track, constraints)
        },
        [track],
    )
}
