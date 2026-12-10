"use client"

import { useLayoutEffect, useRef, type PointerEvent } from "react"

/** Ponto tocado, relativo à prévia, com o tamanho dela no momento do toque. */
export interface GesturePoint {
    x: number
    y: number
    width: number
    height: number
}

export interface CameraGestureHandlers {
    /** Toque simples: dispara na hora (o duplo toque não atrasa o primeiro). */
    onTap?: (point: GesturePoint) => void
    /** Segundo toque perto e logo depois do primeiro: no lugar do segundo `onTap`. */
    onDoubleTap?: (point: GesturePoint) => void
    onPinchStart?: () => void
    /** Escala relativa ao início da pinça (2 = dedos duas vezes mais afastados). */
    onPinch?: (scale: number) => void
    onPinchEnd?: () => void
}

/** Deslocamento máximo de um toque (px). */
export const TAP_SLOP = 10
/** Duração máxima de um toque (ms). */
export const TAP_MAX_MS = 500
/** Janela e distância do segundo toque de um duplo toque. */
export const DOUBLE_TAP_MS = 300
export const DOUBLE_TAP_SLOP = 40

interface Tracked {
    startX: number
    startY: number
    x: number
    y: number
    at: number
}

const distance = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y)

/**
 * Gestos da prévia por Pointer Events: toque, duplo toque e pinça. Um gesto que teve dois dedos nunca vira toque.
 * Devolve os handlers para espalhar no elemento da prévia (que precisa de `touch-action: none`).
 */
export function useCameraGestures(handlers: CameraGestureHandlers) {
    const latest = useRef(handlers)
    useLayoutEffect(() => {
        latest.current = handlers
    })
    const pointers = useRef(new Map<number, Tracked>())
    const pinchStart = useRef<number | null>(null)
    const multi = useRef(false)
    const lastTap = useRef<{ x: number; y: number; at: number } | null>(null)

    const local = (event: PointerEvent<HTMLElement>) => {
        const rect = event.currentTarget.getBoundingClientRect()
        return { x: event.clientX - rect.left, y: event.clientY - rect.top, width: rect.width, height: rect.height }
    }
    const spread = () => {
        const [a, b] = [...pointers.current.values()]
        return a && b ? distance(a, b) : 0
    }
    const endPinch = () => {
        if (pinchStart.current === null || pointers.current.size >= 2) return
        pinchStart.current = null
        latest.current.onPinchEnd?.()
    }

    const onPointerDown = (event: PointerEvent<HTMLElement>) => {
        if (event.pointerType === "mouse" && event.button !== 0) return
        try {
            event.currentTarget.setPointerCapture(event.pointerId)
        } catch {
            // Sem captura (ponteiro já solto): os eventos seguem chegando pelo próprio elemento.
        }
        const point = local(event)
        pointers.current.set(event.pointerId, { startX: point.x, startY: point.y, x: point.x, y: point.y, at: Date.now() })
        if (pointers.current.size === 1) multi.current = false
        if (pointers.current.size === 2) {
            multi.current = true
            // Um toque antes da pinça não forma duplo toque com o que vier depois dela.
            lastTap.current = null
            const start = spread()
            pinchStart.current = start > 0 ? start : null
            if (pinchStart.current !== null) latest.current.onPinchStart?.()
        }
    }

    const onPointerMove = (event: PointerEvent<HTMLElement>) => {
        const tracked = pointers.current.get(event.pointerId)
        if (!tracked) return
        const point = local(event)
        tracked.x = point.x
        tracked.y = point.y
        if (pinchStart.current !== null && pointers.current.size >= 2) latest.current.onPinch?.(spread() / pinchStart.current)
    }

    const onPointerUp = (event: PointerEvent<HTMLElement>) => {
        const tracked = pointers.current.get(event.pointerId)
        if (!tracked) return
        pointers.current.delete(event.pointerId)
        endPinch()
        if (multi.current) {
            if (pointers.current.size === 0) multi.current = false
            return
        }
        const point = local(event)
        const now = Date.now()
        if (distance({ x: tracked.startX, y: tracked.startY }, point) > TAP_SLOP || now - tracked.at > TAP_MAX_MS) return
        const previous = lastTap.current
        if (previous && now - previous.at <= DOUBLE_TAP_MS && distance(previous, point) <= DOUBLE_TAP_SLOP) {
            lastTap.current = null
            latest.current.onDoubleTap?.(point)
            return
        }
        lastTap.current = { x: point.x, y: point.y, at: now }
        latest.current.onTap?.(point)
    }

    const onPointerCancel = (event: PointerEvent<HTMLElement>) => {
        if (!pointers.current.delete(event.pointerId)) return
        endPinch()
        if (pointers.current.size === 0) multi.current = false
        else multi.current = true
    }

    return { onPointerDown, onPointerMove, onPointerUp, onPointerCancel }
}
