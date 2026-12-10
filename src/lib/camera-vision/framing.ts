import { exposureOk, isSharp, type Exposure } from "./quality"
import type { NormRect, VisionRegion } from "./region"

/**
 * Regras do enquadramento e a máquina do disparo automático, puras: o hook só alimenta observações e o relógio.
 */

/** Área do retângulo do objeto (fração da área visível) aceita para o disparo automático. */
export const FRAMING_MIN_AREA = 0.3
export const FRAMING_MAX_AREA = 0.85
/** IoU mínima com a observação anterior para o objeto contar como parado. */
export const STABLE_IOU = 0.9
/** Tempo seguido com tudo certo até o disparo (o anel de contagem). */
export const AUTO_HOLD_MS = 600
/** Depois de um disparo, o objeto precisa sumir da mira por este tempo para rearmar... */
export const REARM_ABSENCE_MS = 400
/** ...ou a região mudar tanto que é outro objeto (IoU abaixo disto). */
export const REARM_IOU = 0.3
/** Peso da observação nova na suavização do destaque. */
export const SMOOTHING_ALPHA = 0.5

export type FramingIssue = "pequeno" | "grande" | "borda" | "borrado" | "exposicao"

export interface Observation {
    region: VisionRegion | null
    sharpness: number
    exposure: Exposure
}

export function rectIoU(a: NormRect, b: NormRect): number {
    const x0 = Math.max(a.x, b.x)
    const y0 = Math.max(a.y, b.y)
    const x1 = Math.min(a.x + a.width, b.x + b.width)
    const y1 = Math.min(a.y + a.height, b.y + b.height)
    const intersection = Math.max(0, x1 - x0) * Math.max(0, y1 - y0)
    const union = a.width * a.height + b.width * b.height - intersection
    return union > 0 ? intersection / union : 0
}

/** Média móvel exponencial do retângulo (sem anterior, a nova). */
export function smoothRect(previous: NormRect | null, next: NormRect, alpha = SMOOTHING_ALPHA): NormRect {
    if (!previous) return next
    const mix = (a: number, b: number) => a + (b - a) * alpha
    return { x: mix(previous.x, next.x), y: mix(previous.y, next.y), width: mix(previous.width, next.width), height: mix(previous.height, next.height) }
}

/** O que impede o disparo automático; `null` = enquadramento bom. Foto de perto dispensa área e borda. */
export function framingIssue({ region, sharpness, exposure }: Observation): FramingIssue | null {
    if (!region) return null
    if (!region.closeUp) {
        const area = region.rect.width * region.rect.height
        if (region.touchesEdge) return "borda"
        if (area < FRAMING_MIN_AREA) return "pequeno"
        if (area > FRAMING_MAX_AREA) return "grande"
    }
    if (!isSharp(sharpness)) return "borrado"
    if (!exposureOk(exposure)) return "exposicao"
    return null
}

export interface AutoCaptureState {
    /** Pode disparar (desarma depois de cada disparo). */
    armed: boolean
    /** Última região observada (para a estabilidade). */
    last: NormRect | null
    /** Início da sequência boa e parada; `null` fora dela. */
    since: number | null
    /** Desde quando não há objeto na mira. */
    lostSince: number | null
    /** Região do último disparo (rearma quando o objeto muda). */
    fired: NormRect | null
}

export const AUTO_CAPTURE_INITIAL: AutoCaptureState = { armed: true, last: null, since: null, lostSince: null, fired: null }

export type AutoCaptureInput = { now: number; observation: { rect: NormRect | null; good: boolean } } | { now: number; observation?: undefined }

export interface AutoCaptureStep {
    state: AutoCaptureState
    /** Anel de contagem: tudo certo e contando. */
    holding: boolean
    fire: boolean
}

/**
 * Um passo do disparo automático. Com observação, atualiza a sequência; sem (só o relógio), confere se a sequência boa
 * já completou `AUTO_HOLD_MS`. Disparar desarma; rearma quando o objeto some por `REARM_ABSENCE_MS` ou vira outro.
 */
export function autoCaptureStep(state: AutoCaptureState, input: AutoCaptureInput): AutoCaptureStep {
    const { now, observation } = input
    if (!observation) {
        if (state.armed && state.since !== null && now - state.since >= AUTO_HOLD_MS) return { state: { ...state, armed: false, since: null, fired: state.last }, holding: false, fire: true }
        return { state, holding: state.since !== null, fire: false }
    }
    const { rect, good } = observation
    if (!rect) {
        const lostSince = state.lostSince ?? now
        const rearm = !state.armed && now - lostSince >= REARM_ABSENCE_MS
        return { state: { ...state, armed: state.armed || rearm, fired: rearm ? null : state.fired, last: null, since: null, lostSince }, holding: false, fire: false }
    }
    let armed = state.armed
    let fired = state.fired
    if (!armed && fired && rectIoU(fired, rect) < REARM_IOU) {
        armed = true
        fired = null
    }
    const stable = state.last !== null && rectIoU(state.last, rect) >= STABLE_IOU
    const since = armed && good && stable ? (state.since ?? now) : null
    const next: AutoCaptureState = { armed, fired, last: rect, since, lostSince: null }
    if (since !== null && now - since >= AUTO_HOLD_MS) return { state: { ...next, armed: false, since: null, fired: rect }, holding: false, fire: true }
    return { state: next, holding: since !== null, fire: false }
}
