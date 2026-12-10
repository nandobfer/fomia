"use client"

import { useEffect, useMemo, useRef, useState } from "react"
import { applyTrackConstraints, cameraControls, clampZoom, zoomConstraints, type ZoomRange } from "@/lib/camera"
import { DIGITAL_ZOOM_MAX } from "@/lib/camera-frame"

/** Quanto tempo o fator continua na tela depois do gesto (ms). */
export const ZOOM_BADGE_MS = 1000

const DIGITAL_RANGE: ZoomRange = { min: 1, max: DIGITAL_ZOOM_MAX, step: 0 }

/**
 * Zoom da prévia: o do sensor (`zoom` do track) quando houver, sem descer de 1× (o 1× é sempre a imagem de abertura);
 * sem ele, ou se o sensor recusar, zoom digital de 1× a 4× (escala da prévia + o mesmo recorte na foto). No sensor, a
 * pinça aplica só o último valor por quadro, sem enfileirar `applyConstraints`.
 */
export function useCameraZoom(track: MediaStreamTrack | null) {
    const sensor = useMemo(() => cameraControls(track).zoom, [track])
    // O fator vale para o track em que foi escolhido: outro track (nova abertura, retry) volta a 1×.
    const [state, setState] = useState<{ track: MediaStreamTrack | null; factor: number; failed: boolean }>({ track, factor: 1, failed: false })
    const [badge, setBadge] = useState(false)
    const current = state.track === track ? state : { track, factor: 1, failed: false }
    const hardware = sensor && !current.failed ? sensor : null
    const range = useMemo<ZoomRange>(() => (hardware ? { min: Math.min(Math.max(1, hardware.min), hardware.max), max: hardware.max, step: hardware.step } : DIGITAL_RANGE), [hardware])
    const factor = clampZoom(current.factor, range)

    const pinchFrom = useRef(factor)
    const pending = useRef<number | null>(null)
    const frame = useRef<number | null>(null)
    const busy = useRef(false)
    const badgeTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

    useEffect(
        () => () => {
            if (frame.current !== null) cancelAnimationFrame(frame.current)
            if (badgeTimer.current) clearTimeout(badgeTimer.current)
            frame.current = null
            pending.current = null
        },
        [track],
    )

    const flush = () => {
        frame.current = null
        if (busy.current || pending.current === null || !track || !hardware) return
        const value = pending.current
        pending.current = null
        busy.current = true
        void applyTrackConstraints(track, zoomConstraints(value, hardware)).then((ok) => {
            busy.current = false
            if (!ok) {
                pending.current = null
                setState((previous) => ({ track, factor: previous.track === track ? previous.factor : 1, failed: true }))
                return
            }
            if (pending.current !== null) frame.current = requestAnimationFrame(flush)
        })
    }

    const set = (next: number) => {
        const value = clampZoom(next, range)
        setState({ track, factor: value, failed: current.failed })
        if (!hardware || !track) return
        pending.current = value
        if (frame.current === null) frame.current = requestAnimationFrame(flush)
    }

    const showBadge = (hideLater: boolean) => {
        if (badgeTimer.current) clearTimeout(badgeTimer.current)
        badgeTimer.current = null
        setBadge(true)
        if (hideLater) badgeTimer.current = setTimeout(() => setBadge(false), ZOOM_BADGE_MS)
    }

    return {
        factor,
        /** Escala da prévia e do recorte da foto (1 com o zoom do sensor). */
        digitalZoom: hardware ? 1 : factor,
        badge,
        start: () => {
            pinchFrom.current = factor
            showBadge(false)
        },
        pinch: (scale: number) => set(pinchFrom.current * scale),
        end: () => showBadge(true),
        reset: () => {
            set(range.min)
            showBadge(true)
        },
    }
}
