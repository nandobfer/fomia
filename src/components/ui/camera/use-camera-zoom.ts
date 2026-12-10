"use client"

import { useEffect, useMemo, useRef, useState } from "react"
import { applyTrackConstraints, cameraControls, clampZoom, zoomConstraints, type ZoomRange } from "@/lib/camera"
import { DIGITAL_ZOOM_MAX } from "@/lib/camera-frame"

/** Quanto tempo o fator continua na tela depois do gesto (ms). */
export const ZOOM_BADGE_MS = 1000

/** Fila do zoom do sensor de um track: só o último valor pendente, um `applyConstraints` por vez. */
interface ZoomQueue {
    track: MediaStreamTrack
    pending: number | null
    frame: number | null
    busy: boolean
    /** Último zoom que o sensor confirmou. */
    applied: number
}

interface ZoomState {
    track: MediaStreamTrack | null
    factor: number
    /** O sensor recusou: zoom digital por cima do zoom em que o sensor ficou (`base`). */
    failed: boolean
    base: number
}

const initial = (track: MediaStreamTrack | null): ZoomState => ({ track, factor: 1, failed: false, base: 1 })

/** Zoom que o sensor está entregando: o efetivo do track, ou o último confirmado. */
function sensorZoomOf(track: MediaStreamTrack, fallback: number): number {
    try {
        const zoom = (track.getSettings?.() as { zoom?: unknown } | undefined)?.zoom
        return typeof zoom === "number" && Number.isFinite(zoom) && zoom > 0 ? zoom : fallback
    } catch {
        return fallback
    }
}

/**
 * Zoom da prévia: o do sensor (`zoom` do track) quando houver, sem descer de 1× (o 1× é sempre a imagem de abertura);
 * sem ele, zoom digital de 1× a 4× (escala da prévia + o mesmo recorte na foto). Se o sensor recusar, o digital passa a
 * valer por cima do zoom em que o sensor ficou: o fator mostrado é o total. No sensor, a pinça aplica só o último valor
 * por quadro, sem enfileirar `applyConstraints`; a fila pertence ao track e o que chega de um track antigo é ignorado.
 */
export function useCameraZoom(track: MediaStreamTrack | null) {
    const sensor = useMemo(() => cameraControls(track).zoom, [track])
    // O fator vale para o track em que foi escolhido: outro track (nova abertura, retry) volta a 1×.
    const [state, setState] = useState<ZoomState>(() => initial(track))
    const [badge, setBadge] = useState(false)
    const current = state.track === track ? state : initial(track)
    const hardware = sensor && !current.failed ? sensor : null
    const range = useMemo<ZoomRange>(() => {
        if (hardware) return { min: Math.min(Math.max(1, hardware.min), hardware.max), max: hardware.max, step: hardware.step }
        return { min: current.base, max: current.base * DIGITAL_ZOOM_MAX, step: 0 }
    }, [hardware, current.base])
    const factor = clampZoom(current.factor, range)

    const pinchFrom = useRef(factor)
    const queue = useRef<ZoomQueue | null>(null)
    const badgeTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
    // Track ainda na prévia: a resposta da restauração do sensor só vale para ele.
    const liveTrack = useRef(track)

    /**
     * Volta do sensor a 1× em andamento (uma por track) e a pinça feita depois do último duplo toque (`null`: nenhuma).
     * Outro duplo toque reaproveita a mesma volta e descarta a pinça anterior a ele.
     */
    const restoring = useRef<{ track: MediaStreamTrack; pinched: number | null } | null>(null)

    useEffect(() => {
        liveTrack.current = track
        return () => {
            liveTrack.current = null
            if (queue.current?.frame != null) cancelAnimationFrame(queue.current.frame)
            queue.current = null
            restoring.current = null
            if (badgeTimer.current) clearTimeout(badgeTimer.current)
        }
    }, [track])

    /**
     * Depois de uma recusa, o duplo toque tenta devolver o sensor ao 1×: confirmado, o zoom do sensor volta a valer (base
     * 1, pinça pelo sensor de novo) no 1× ou, se houve pinça depois do último duplo toque, no fator dela, que segue para
     * o sensor pela mesma fila; recusado de novo, fica na base em que o sensor parou.
     */
    const restoreSensor = () => {
        if (!sensor || !track || !current.failed || restoring.current?.track === track) return
        const limits: ZoomRange = { min: Math.min(Math.max(1, sensor.min), sensor.max), max: sensor.max, step: sensor.step }
        const pending = { track, pinched: null as number | null }
        restoring.current = pending
        void applyTrackConstraints(track, zoomConstraints(limits.min, sensor)).then((ok) => {
            if (restoring.current !== pending) return
            restoring.current = null
            if (!ok || liveTrack.current !== track) return
            queue.current = null
            const factor = pending.pinched === null ? limits.min : clampZoom(pending.pinched, limits)
            setState({ track, factor, failed: false, base: 1 })
            const owned = queueFor(track)
            owned.applied = limits.min
            if (pending.pinched !== null) enqueue(owned, factor, sensor)
        })
    }

    const queueFor = (active: MediaStreamTrack) => {
        if (queue.current?.track !== active) queue.current = { track: active, pending: null, frame: null, busy: false, applied: Math.min(Math.max(1, sensor?.min ?? 1), sensor?.max ?? 1) }
        return queue.current
    }

    const flush = (owned: ZoomQueue, limits: ZoomRange) => {
        owned.frame = null
        if (queue.current !== owned || owned.busy || owned.pending === null) return
        const value = owned.pending
        owned.pending = null
        owned.busy = true
        void applyTrackConstraints(owned.track, zoomConstraints(value, limits)).then((ok) => {
            owned.busy = false
            // Resposta de um track que já saiu (aba oculta, nova abertura): não mexe na fila nem no estado do atual.
            if (queue.current !== owned) return
            if (!ok) {
                owned.pending = null
                const base = sensorZoomOf(owned.track, owned.applied)
                setState((previous) => ({ track: owned.track, factor: previous.track === owned.track ? previous.factor : 1, failed: true, base }))
                return
            }
            owned.applied = value
            if (owned.pending !== null) owned.frame = requestAnimationFrame(() => flush(owned, limits))
        })
    }

    const enqueue = (owned: ZoomQueue, value: number, limits: ZoomRange) => {
        owned.pending = value
        if (owned.frame === null) owned.frame = requestAnimationFrame(() => flush(owned, limits))
    }

    const set = (next: number, pinched: boolean) => {
        const value = clampZoom(next, range)
        if (restoring.current?.track === track) restoring.current.pinched = pinched ? value : null
        setState({ ...current, track, factor: value })
        if (!hardware || !track) return
        enqueue(queueFor(track), value, hardware)
    }

    const showBadge = (hideLater: boolean) => {
        if (badgeTimer.current) clearTimeout(badgeTimer.current)
        badgeTimer.current = null
        setBadge(true)
        if (hideLater) badgeTimer.current = setTimeout(() => setBadge(false), ZOOM_BADGE_MS)
    }

    return {
        factor,
        /** Escala da prévia e do recorte da foto (1 com o zoom do sensor; sobre a base do sensor depois de uma recusa). */
        digitalZoom: hardware ? 1 : factor / current.base,
        badge,
        start: () => {
            pinchFrom.current = factor
            showBadge(false)
        },
        pinch: (scale: number) => set(pinchFrom.current * scale, true),
        end: () => showBadge(true),
        reset: () => {
            set(range.min, false)
            restoreSensor()
            showBadge(true)
        },
    }
}
