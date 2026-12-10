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
    /** Sequência do toque atual: resposta de um toque anterior (ou de outro track) não mexe na atual. */
    const sequence = useRef<object | null>(null)

    const cancel = () => {
        if (restartTimer.current) clearTimeout(restartTimer.current)
        if (holdTimer.current) clearTimeout(holdTimer.current)
        restartTimer.current = null
        holdTimer.current = null
        pending.current = null
        sequence.current = null
    }

    useEffect(() => cancel, [track])

    const focusAt = useCallback(
        (point: FramePoint | null) => {
            cancel()
            if (!track) return
            const token = {}
            sequence.current = token
            const live = () => sequence.current === token
            const controls = cameraControls(track)
            const atPoint = point ? focusAtConstraints(point, controls) : null
            const cycle = continuousFocusConstraints(controls)
            const restart = focusRestartConstraints(controls)
            /**
             * Volta ao contínuo. Se a volta com o ponto falhar, tenta o contínuo sem ponto; depois do `manual`, se ainda
             * falhar, tenta mais uma vez em seguida: a lente não pode ficar parada na distância manual.
             */
            const resumeNow = () => {
                if (restartTimer.current) clearTimeout(restartTimer.current)
                restartTimer.current = null
                pending.current = null
                const plain = async () => {
                    if (!cycle || !live()) return
                    if ((await applyTrackConstraints(track, cycle)) || !live() || !restart) return
                    restartTimer.current = setTimeout(() => {
                        restartTimer.current = null
                        if (live()) void applyTrackConstraints(track, cycle)
                    }, FOCUS_RESTART_MS)
                }
                if (!atPoint) {
                    void plain()
                    return
                }
                const restore = defaultFocusRegionConstraints(controls)
                if (restore) holdTimer.current = setTimeout(() => void applyTrackConstraints(track, restore), FOCUS_HOLD_MS)
                void applyTrackConstraints(track, atPoint).then((ok) => {
                    if (ok || !live()) return
                    if (holdTimer.current) clearTimeout(holdTimer.current)
                    holdTimer.current = null
                    void plain()
                })
            }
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
