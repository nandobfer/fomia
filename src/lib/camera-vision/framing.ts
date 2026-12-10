import { exposureOk, isSharp, type Exposure } from "./quality"
import type { NormRect, VisionRegion } from "./region"

/**
 * Regras do enquadramento e a máquina do disparo automático, puras: o hook só alimenta observações.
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
/**
 * Maior intervalo entre duas análises para a sequência continuar: mais que isso, o objeto pode ter mexido sem ser
 * visto e a janela recomeça (modelos mais lentos que isso não disparam sozinhos; o manual continua).
 */
export const MAX_OBSERVATION_GAP_MS = 1000
/**
 * Idade máxima de uma análise ao chegar (do quadro copiado até o resultado): mais velha que isso, não conta para a
 * contagem nem dispara (a cena já pode ser outra). A foto do disparo sai do próprio quadro analisado.
 */
export const MAX_RESULT_AGE_MS = 1000
/**
 * Foto de perto: movimento máximo entre quadros seguidos (`frameMotion`, diferença média nos pixels com detalhe, tons
 * 0–255) para o conteúdo contar como parado. Constante de partida, a calibrar com a mão real no aparelho.
 */
export const CLOSE_UP_MOTION_MAX = 20
/** Peso da observação nova na suavização do destaque. */
export const SMOOTHING_ALPHA = 0.5

export type FramingIssue = "pequeno" | "grande" | "borda" | "borrado" | "exposicao"

export interface Observation {
    region: VisionRegion | null
    sharpness: number
    exposure: Exposure
    /** Diferença média para o quadro analisado antes (`null` no primeiro ou com outro tamanho). */
    motion: number | null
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
    /** Quando a última observação chegou (lacuna maior que `MAX_OBSERVATION_GAP_MS` recomeça a janela). */
    lastAt: number | null
    /** Início da sequência boa e parada; `null` fora dela. */
    since: number | null
    /** Desde quando não há objeto na mira. */
    lostSince: number | null
    /** Região do último disparo (rearma quando o objeto muda). */
    fired: NormRect | null
}

export const AUTO_CAPTURE_INITIAL: AutoCaptureState = { armed: true, last: null, lastAt: null, since: null, lostSince: null, fired: null }

export interface AutoCaptureObservation {
    rect: NormRect | null
    good: boolean
    /** Foto de perto: o retângulo é sempre a tela inteira, então a estabilidade vem do conteúdo (`motion`). */
    closeUp?: boolean
    /** Diferença média do quadro analisado para o anterior (`frameMotion`); `null` sem anterior comparável. */
    motion?: number | null
    /** Quando o resultado chegou (`now` é quando o quadro foi copiado); sem ele, conta como na hora. */
    receivedAt?: number
}

export interface AutoCaptureInput {
    now: number
    observation: AutoCaptureObservation
}

export interface AutoCaptureStep {
    state: AutoCaptureState
    /** Anel de contagem: tudo certo e contando. */
    holding: boolean
    fire: boolean
}

/** O objeto está parado em relação à observação anterior (contínua, sem lacuna)? */
function isStable(state: AutoCaptureState, now: number, { rect, closeUp, motion, receivedAt }: AutoCaptureObservation): boolean {
    if (!rect || state.last === null || state.lastAt === null || now - state.lastAt > MAX_OBSERVATION_GAP_MS) return false
    if (receivedAt !== undefined && receivedAt - now > MAX_RESULT_AGE_MS) return false
    if (closeUp) return motion !== null && motion !== undefined && motion <= CLOSE_UP_MOTION_MAX
    return rectIoU(state.last, rect) >= STABLE_IOU
}

/**
 * Um passo do disparo automático, sempre com uma observação nova: o disparo só sai na observação que completa
 * `AUTO_HOLD_MS` de sequência boa e parada (nunca só pelo relógio, com o objeto podendo ter saído depois da última
 * análise). Lacuna entre análises maior que `MAX_OBSERVATION_GAP_MS` recomeça a sequência. Disparar desarma; rearma
 * quando o objeto some por `REARM_ABSENCE_MS` ou vira outro.
 */
export function autoCaptureStep(state: AutoCaptureState, { now, observation }: AutoCaptureInput): AutoCaptureStep {
    const { rect, good } = observation
    if (!rect) {
        const lostSince = state.lostSince ?? now
        const rearm = !state.armed && now - lostSince >= REARM_ABSENCE_MS
        return { state: { ...state, armed: state.armed || rearm, fired: rearm ? null : state.fired, last: null, lastAt: now, since: null, lostSince }, holding: false, fire: false }
    }
    let armed = state.armed
    let fired = state.fired
    if (!armed && fired && rectIoU(fired, rect) < REARM_IOU) {
        armed = true
        fired = null
    }
    const stable = isStable(state, now, observation)
    const since = armed && good && stable ? (state.since ?? now) : null
    const next: AutoCaptureState = { armed, fired, last: rect, lastAt: now, since, lostSince: null }
    if (since !== null && now - since >= AUTO_HOLD_MS) return { state: { ...next, armed: false, since: null, fired: rect }, holding: false, fire: true }
    return { state: next, holding: since !== null, fire: false }
}

/** Sem pinça, captura ou reconhecimento: a contagem para e a estabilidade recomeça com observações novas. */
export const suspendAutoCapture = (state: AutoCaptureState): AutoCaptureState => ({ ...state, last: null, lastAt: null, since: null })
