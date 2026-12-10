"use client"

import { useEffect, useRef, useState } from "react"
import { AUTO_CAPTURE_INITIAL, autoCaptureStep, framingIssue, suspendAutoCapture, type AutoCaptureState } from "@/lib/camera-vision/framing"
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
 * Disparo automático: alimenta a máquina pura (`autoCaptureStep`) com cada quadro analisado. O anel só anima pelo
 * relógio; a foto sai na análise que completa a janela, com o objeto daquele quadro (nunca com um retângulo antigo
 * depois de uma análise atrasada). Desligado (pinça, captura, sem reconhecimento), a contagem para e a estabilidade
 * recomeça só com observações novas. Devolve se o anel está contando e uma chave que muda a cada nova contagem.
 */
export function useAutoCapture({ frame, enabled, onFire }: { frame: VisionFrame | null; enabled: boolean; onFire: (frame: VisionFrame) => void }) {
    const state = useRef<AutoCaptureState>(AUTO_CAPTURE_INITIAL)
    const latest = useRef<VisionFrame | null>(null)
    const fire = useRef(onFire)
    const [holding, setHolding] = useState(false)
    const [holdKey, setHoldKey] = useState(0)

    useEffect(() => {
        fire.current = onFire
    })

    useEffect(() => {
        if (!enabled || !frame || latest.current === frame) return
        latest.current = frame
        const { region, motion } = frame.observation
        const step = autoCaptureStep(state.current, {
            now: frame.at,
            observation: { rect: region?.rect ?? null, good: Boolean(region) && framingIssue(frame.observation) === null, closeUp: region?.closeUp ?? false, motion, receivedAt: frame.receivedAt },
        })
        const started = step.holding && state.current.since === null
        state.current = step.state
        setHolding(step.holding)
        if (started) setHoldKey((key) => key + 1)
        if (step.fire) fire.current(frame)
    }, [frame, enabled])

    // Desligado: o anel some na hora e a sequência recomeça (o retângulo de antes da pinça não vale para a nova escala).
    const [wasEnabled, setWasEnabled] = useState(enabled)
    if (wasEnabled !== enabled) {
        setWasEnabled(enabled)
        if (!enabled) setHolding(false)
    }
    useEffect(() => {
        if (enabled) return
        state.current = suspendAutoCapture(state.current)
    }, [enabled])

    return { holding: enabled && holding, holdKey }
}
