"use client"

import { useCallback, useEffect, useRef } from "react"
import {
    FOCUS_HOLD_MS,
    FOCUS_RESTART_MS,
    applyTrackConstraints,
    cameraControls,
    continuousFocusConstraints,
    defaultFocusRegionConstraints,
    focusAtConstraints,
    focusRestartConstraints,
    type FramePoint,
} from "@/lib/camera"

/**
 * Foco ao tocar. Quando o track aceita `manual` com distância, cada toque reinicia a busca de foco: `manual` e, depois de
 * `FOCUS_RESTART_MS`, o contínuo de novo (com o ponto do sensor, quando houver foco por ponto). Sem `manual`, aplica
 * direto o contínuo com o ponto; sem ponto, reaplica o contínuo. Com ponto, depois de `FOCUS_HOLD_MS` volta à região
 * padrão (centro). Falhas são ignoradas: o anel aparece igual. Os temporizadores param a cada toque, ao trocar de track
 * e ao desmontar; `settle` (início da pinça) aplica na hora o contínuo pendente, para o foco não ficar travado no manual.
 */
export function useCameraFocus(track: MediaStreamTrack | null) {
    const restartTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
    const holdTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
    /** O contínuo que ainda vai voltar depois do `manual`. */
    const pending = useRef<(() => void) | null>(null)

    const cancel = () => {
        if (restartTimer.current) clearTimeout(restartTimer.current)
        if (holdTimer.current) clearTimeout(holdTimer.current)
        restartTimer.current = null
        holdTimer.current = null
        pending.current = null
    }

    useEffect(() => cancel, [track])

    const focusAt = useCallback(
        (point: FramePoint | null) => {
            cancel()
            if (!track) return
            const controls = cameraControls(track)
            const atPoint = point ? focusAtConstraints(point, controls) : null
            const resume = atPoint ?? continuousFocusConstraints(controls)
            const resumeNow = () => {
                if (restartTimer.current) clearTimeout(restartTimer.current)
                restartTimer.current = null
                pending.current = null
                if (resume) void applyTrackConstraints(track, resume)
                const restore = atPoint ? defaultFocusRegionConstraints(controls) : null
                if (restore) holdTimer.current = setTimeout(() => void applyTrackConstraints(track, restore), FOCUS_HOLD_MS)
            }
            const restart = focusRestartConstraints(controls)
            if (!restart) {
                resumeNow()
                return
            }
            void applyTrackConstraints(track, restart)
            pending.current = resumeNow
            restartTimer.current = setTimeout(resumeNow, FOCUS_RESTART_MS)
        },
        [track],
    )

    const settle = useCallback(() => pending.current?.(), [])

    return { focusAt, settle }
}
