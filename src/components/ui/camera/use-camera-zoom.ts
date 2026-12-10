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

const opening = (track: MediaStreamTrack | null, factor: number): ZoomState => ({ track, factor, failed: false, base: 1 })

/** Faixa do sensor que a pinça usa: a partir de 1× (ou do mínimo do sensor, se for maior). */
const sensorLimits = (sensor: ZoomRange): ZoomRange => ({ min: Math.min(Math.max(1, sensor.min), sensor.max), max: sensor.max, step: sensor.step })

/** O fator de abertura dentro da faixa (nunca abaixo do mínimo dela). */
const homeOf = (initial: number, range: ZoomRange) => clampZoom(Math.max(initial, range.min), range)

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
 * O sensor ficou no zoom pedido: a promessa resolvida não basta, porque o navegador pode ignorar o conjunto `advanced`
 * que não consegue cumprir e resolver mesmo assim. Com `getSettings().zoom`, confere o efetivo contra o valor já
 * arredondado pelo `step`, com folga menor que meio passo (o zoom anterior, um passo ao lado, não passa); sem ele,
 * vale a resposta.
 */
function sensorReached(track: MediaStreamTrack, wanted: number, range: ZoomRange): boolean {
    const effective = sensorZoomOf(track, Number.NaN)
    if (Number.isNaN(effective)) return true
    const tolerance = range.step > 0 ? range.step / 4 : 0.01
    return Math.abs(effective - clampZoom(wanted, range)) <= tolerance
}

/**
 * Zoom da prévia: o do sensor (`zoom` do track) quando houver, sem descer de 1×;
 * sem ele, zoom digital de 1× a 4× (escala da prévia + o mesmo recorte na foto). Se o sensor recusar, o digital passa a
 * valer por cima do zoom em que o sensor ficou: o fator mostrado é o total. No sensor, a pinça aplica só o último valor
 * por quadro, sem enfileirar `applyConstraints`; a fila pertence ao track e o que chega de um track antigo é ignorado.
 * `initial` é o fator de abertura (padrão 1×; o leitor de código de barras abre em 2× para a pessoa afastar o celular):
 * cada track novo começa nele (no sensor, limitado ao máximo dele) e o duplo toque volta para ele; quem calcula o fator
 * pelo track (o leitor, pela distância mínima de foco) passa o valor já calculado no mesmo render em que o track chega.
 * `digitalMax` é o teto do zoom digital (padrão `DIGITAL_ZOOM_MAX`; o leitor usa menos, porque a prévia ampliada amolece).
 */
export function useCameraZoom(track: MediaStreamTrack | null, { initial = 1, digitalMax = DIGITAL_ZOOM_MAX }: { initial?: number; digitalMax?: number } = {}) {
    const sensor = useMemo(() => cameraControls(track).zoom, [track])
    // O fator vale para o track em que foi escolhido: outro track (nova abertura, retry) volta ao de abertura.
    const [state, setState] = useState<ZoomState>(() => opening(track, initial))
    // O fator na tela pertence ao track do gesto: com outro track (câmera parada e reaberta), não reaparece sozinho.
    const [badgeOf, setBadgeOf] = useState<{ track: MediaStreamTrack | null } | null>(null)
    const badge = badgeOf !== null && badgeOf.track === track
    const current = state.track === track ? state : opening(track, initial)
    const hardware = sensor && !current.failed ? sensor : null
    const range = useMemo<ZoomRange>(() => {
        if (hardware) return sensorLimits(hardware)
        return { min: current.base, max: current.base * digitalMax, step: 0 }
    }, [hardware, current.base, digitalMax])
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
        const limits = sensorLimits(sensor)
        const home = homeOf(initial, limits)
        const pending = { track, pinched: null as number | null }
        restoring.current = pending
        void applyTrackConstraints(track, zoomConstraints(home, sensor)).then((ok) => {
            if (restoring.current !== pending) return
            restoring.current = null
            if (!ok || liveTrack.current !== track || !sensorReached(track, home, sensor)) return
            queue.current = null
            const factor = pending.pinched === null ? home : clampZoom(pending.pinched, limits)
            setState({ track, factor, failed: false, base: 1 })
            const owned = queueFor(track)
            owned.applied = home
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
            if (!ok || !sensorReached(owned.track, value, limits)) {
                owned.pending = null
                const base = sensorZoomOf(owned.track, owned.applied)
                setState((previous) => ({ track: owned.track, factor: previous.track === owned.track ? previous.factor : value, failed: true, base }))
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

    // Abertura acima de 1× com zoom do sensor: o track novo recebe o fator de abertura pela mesma fila.
    const openingSensor = useRef<MediaStreamTrack | null>(null)
    useEffect(() => {
        if (!track || !sensor || openingSensor.current === track) return
        openingSensor.current = track
        const limits = sensorLimits(sensor)
        const home = homeOf(initial, limits)
        if (home > limits.min) enqueue(queueFor(track), home, sensor)
        // eslint-disable-next-line react-hooks/exhaustive-deps -- só na chegada de cada track (a fila e o fator são dele)
    }, [track, sensor])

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
        setBadgeOf({ track })
        if (hideLater) badgeTimer.current = setTimeout(() => setBadgeOf(null), ZOOM_BADGE_MS)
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
            set(homeOf(initial, range), false)
            restoreSensor()
            showBadge(true)
        },
    }
}
