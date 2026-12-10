"use client"

import { useEffect, useRef, useState } from "react"
import { AUTO_CAPTURE_INITIAL, AUTO_HOLD_MS, autoCaptureStep, framingIssue, type AutoCaptureState } from "@/lib/camera-vision/framing"
import type { VisionFrame } from "./use-camera-vision"

/** Sem reconhecimento por este tempo, o disparo manual volta ao destaque. */
export const MANUAL_HINT_MS = 4000

/**
 * O disparo manual fica discreto enquanto o automático trabalha e volta ao destaque depois de `MANUAL_HINT_MS` sem
 * objeto reconhecido (fruta, granel, embalagem transparente) ou sem reconhecimento.
 */
export function useManualDiscreet(recognizing: boolean, recognized: boolean): boolean {
    const [idle, setIdle] = useState(false)
    const waiting = recognizing && !recognized
    // Objeto (ou reconhecimento) de volta: a espera recomeça do zero.
    const [wasWaiting, setWasWaiting] = useState(waiting)
    if (wasWaiting !== waiting) {
        setWasWaiting(waiting)
        setIdle(false)
    }
    useEffect(() => {
        if (!waiting) return
        const timer = setTimeout(() => setIdle(true), MANUAL_HINT_MS)
        return () => clearTimeout(timer)
    }, [waiting])
    return recognizing && !idle
}

/**
 * Disparo automático: alimenta a máquina pura (`autoCaptureStep`) com cada quadro analisado e com o relógio (o disparo
 * sai no fim do anel, sem esperar a próxima inferência). Devolve se o anel está contando e uma chave que muda a cada
 * nova contagem (o anel recomeça do zero).
 */
export function useAutoCapture({ frame, enabled, onFire }: { frame: VisionFrame | null; enabled: boolean; onFire: (frame: VisionFrame) => void }) {
    const state = useRef<AutoCaptureState>(AUTO_CAPTURE_INITIAL)
    const latest = useRef<VisionFrame | null>(null)
    const fire = useRef(onFire)
    const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
    const [holding, setHolding] = useState(false)
    const [holdKey, setHoldKey] = useState(0)

    useEffect(() => {
        fire.current = onFire
    })

    const clearTimer = () => {
        if (timer.current) clearTimeout(timer.current)
        timer.current = null
    }

    useEffect(() => {
        if (!enabled || !frame || latest.current === frame) return
        latest.current = frame
        const { region } = frame.observation
        const step = autoCaptureStep(state.current, { now: frame.at, observation: { rect: region?.rect ?? null, good: Boolean(region) && framingIssue(frame.observation) === null } })
        const started = step.holding && state.current.since === null
        state.current = step.state
        if (step.fire) {
            clearTimer()
            setHolding(false)
            fire.current(frame)
            return
        }
        setHolding(step.holding)
        if (!step.holding) {
            clearTimer()
            return
        }
        if (!started) return
        setHoldKey((key) => key + 1)
        clearTimer()
        const since = step.state.since ?? frame.at
        timer.current = setTimeout(() => {
            timer.current = null
            const tick = autoCaptureStep(state.current, { now: since + AUTO_HOLD_MS })
            state.current = tick.state
            setHolding(tick.holding && !tick.fire)
            if (tick.fire && latest.current) fire.current(latest.current)
        }, Math.max(0, since + AUTO_HOLD_MS - frame.at))
    }, [frame, enabled])

    // Desligado (captura, sem reconhecimento): o anel some e a contagem pendente é cancelada.
    const [wasEnabled, setWasEnabled] = useState(enabled)
    if (wasEnabled !== enabled) {
        setWasEnabled(enabled)
        if (!enabled) setHolding(false)
    }
    useEffect(() => {
        if (enabled) return
        clearTimer()
        state.current = { ...state.current, since: null }
    }, [enabled])

    useEffect(() => clearTimer, [])

    return { holding: enabled && holding, holdKey }
}
