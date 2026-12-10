import { describe, expect, it } from "vitest"
import {
    AUTO_CAPTURE_INITIAL,
    AUTO_HOLD_MS,
    CLOSE_UP_MOTION_MAX,
    FRAMING_MAX_AREA,
    FRAMING_MIN_AREA,
    MAX_OBSERVATION_GAP_MS,
    MAX_RESULT_AGE_MS,
    REARM_ABSENCE_MS,
    autoCaptureStep,
    framingIssue,
    rectIoU,
    smoothRect,
    suspendAutoCapture,
    type AutoCaptureObservation,
    type AutoCaptureState,
    type Observation,
} from "@/lib/camera-vision/framing"
import { SHARPNESS_MIN } from "@/lib/camera-vision/quality"
import type { NormRect, VisionRegion } from "@/lib/camera-vision/region"

/** Regras do enquadramento, estabilidade, suavização e a máquina do disparo automático. */

const region = (rect: NormRect, extra: Partial<VisionRegion> = {}): VisionRegion => ({ rect, coverage: rect.width * rect.height * 0.9, touchesEdge: false, closeUp: false, quad: null, ...extra })
const observation = (value: VisionRegion | null, extra: Partial<Observation> = {}): Observation => ({ region: value, sharpness: SHARPNESS_MIN * 3, exposure: { mean: 120, clipped: 0 }, motion: null, ...extra })
const square = (side: number, x = (1 - side) / 2, y = (1 - side) / 2): NormRect => ({ x, y, width: side, height: side })
const RECT = square(0.6)
const FULL = { x: 0, y: 0, width: 1, height: 1 }

describe("enquadramento", () => {
    it(`aceita objeto entre ${FRAMING_MIN_AREA * 100}% e ${FRAMING_MAX_AREA * 100}% da área, sem encostar na borda`, () => {
        expect(framingIssue(observation(region(square(Math.sqrt(0.31)))))).toBeNull()
        expect(framingIssue(observation(region(square(Math.sqrt(0.84)))))).toBeNull()
        expect(framingIssue(observation(region(square(Math.sqrt(0.29)))))).toBe("pequeno")
        expect(framingIssue(observation(region(square(Math.sqrt(0.86)))))).toBe("grande")
        expect(framingIssue(observation(region(RECT, { touchesEdge: true })))).toBe("borda")
    })

    it("exige nitidez e exposição", () => {
        expect(framingIssue(observation(region(RECT), { sharpness: SHARPNESS_MIN / 2 }))).toBe("borrado")
        expect(framingIssue(observation(region(RECT), { exposure: { mean: 10, clipped: 0 } }))).toBe("exposicao")
    })

    it("foto de perto dispensa área e borda, mas não nitidez", () => {
        const closeUp = region({ x: 0, y: 0, width: 1, height: 1 }, { closeUp: true, touchesEdge: true, coverage: 0.95 })
        expect(framingIssue(observation(closeUp))).toBeNull()
        expect(framingIssue(observation(closeUp, { sharpness: 1 }))).toBe("borrado")
    })
})

describe("estabilidade e suavização", () => {
    it("IoU: igual 1, disjunto 0, deslocado no meio", () => {
        expect(rectIoU(RECT, RECT)).toBeCloseTo(1, 10)
        expect(rectIoU(square(0.2, 0, 0), square(0.2, 0.5, 0.5))).toBe(0)
        expect(rectIoU(square(0.4, 0, 0), square(0.4, 0.2, 0))).toBeCloseTo(1 / 3, 5)
    })

    it("suaviza entre o anterior e o novo; sem anterior, o novo", () => {
        expect(smoothRect(null, RECT)).toEqual(RECT)
        expect(smoothRect(square(0.4, 0, 0), square(0.4, 0.2, 0.2), 0.5)).toEqual(square(0.4, 0.1, 0.1))
    })
})

/** Passos com observação a cada 100 ms. */
type Frame = AutoCaptureObservation | { gap: number }

/** Passos com observação a cada 100 ms (`{ gap }` pula esse tempo sem análise). */
function run(state: AutoCaptureState, start: number, frames: readonly Frame[]) {
    let current = state
    const fires: number[] = []
    let holding = false
    let now = start
    frames.forEach((frame) => {
        if ("gap" in frame) {
            now += frame.gap
            return
        }
        const step = autoCaptureStep(current, { now, observation: frame })
        current = step.state
        holding = step.holding
        if (step.fire) fires.push(now)
        now += 100
    })
    return { state: current, fires, holding }
}
const good = { rect: RECT, good: true }
const bad = { rect: RECT, good: false }
const gone = { rect: null, good: false }

describe("disparo automático", () => {
    it(`dispara depois de ${AUTO_HOLD_MS} ms seguidos bem enquadrado e parado`, () => {
        // 1ª observação não tem com quem comparar; a contagem começa na 2ª (100 ms) e completa em 700 ms.
        const result = run(AUTO_CAPTURE_INITIAL, 0, Array(8).fill(good))
        expect(result.fires).toEqual([100 + AUTO_HOLD_MS])
    })

    it("só dispara numa análise nova: o fim do anel sem resultado não tira a foto", () => {
        const counting = run(AUTO_CAPTURE_INITIAL, 0, [good, good])
        expect(counting.holding).toBe(true)
        // A próxima análise demora além do anel e mostra o objeto em outro lugar: nada de foto, a janela recomeça.
        const moved = autoCaptureStep(counting.state, { now: 100 + AUTO_HOLD_MS + 200, observation: { rect: square(0.6, 0.05, 0.3), good: true } })
        expect(moved.fire).toBe(false)
        expect(moved.holding).toBe(false)
    })

    it(`análise que chega mais de ${MAX_RESULT_AGE_MS} ms depois do quadro não completa a janela nem dispara`, () => {
        // Contando desde 100 ms; o quadro copiado em 700 ms completaria a janela, mas o resultado chega em 1800 ms.
        const counting = run(AUTO_CAPTURE_INITIAL, 0, Array(7).fill(good))
        expect(counting.holding).toBe(true)
        const stale = autoCaptureStep(counting.state, { now: 700, observation: { ...good, receivedAt: 700 + MAX_RESULT_AGE_MS + 100 } })
        expect(stale.fire).toBe(false)
        expect(stale.holding).toBe(false)
        // O mesmo quadro chegando a tempo dispara.
        expect(autoCaptureStep(counting.state, { now: 700, observation: { ...good, receivedAt: 900 } }).fire).toBe(true)
    })

    it(`lacuna de análise maior que ${MAX_OBSERVATION_GAP_MS} ms recomeça a janela, mesmo com o objeto igual`, () => {
        const late = run(AUTO_CAPTURE_INITIAL, 0, [good, good, { gap: MAX_OBSERVATION_GAP_MS + 100 }, good])
        expect(late.fires).toEqual([])
        expect(late.holding).toBe(false)
        // Depois da lacuna, só uma sequência nova completa a janela.
        const after = run(late.state, 1500, Array(8).fill(good))
        expect(after.fires).toEqual([1500 + 100 * Math.ceil(AUTO_HOLD_MS / 100)])
    })

    it("suspenso (pinça): a contagem para e recomeça só com observações novas", () => {
        const counting = run(AUTO_CAPTURE_INITIAL, 0, [good, good, good, good, good])
        expect(counting.holding).toBe(true)
        const resumed = run(suspendAutoCapture(counting.state), 500, [good, good])
        // A primeira observação depois da pinça não tem anterior: só a segunda volta a contar, do zero.
        expect(resumed.fires).toEqual([])
        expect(resumed.state.since).toBe(600)
    })

    it("foto de perto: parada pelo conteúdo; deslizando sobre a nota, não dispara", () => {
        const still = { rect: FULL, good: true, closeUp: true, motion: 2 }
        expect(run(AUTO_CAPTURE_INITIAL, 0, Array(8).fill(still)).fires).toEqual([100 + AUTO_HOLD_MS])
        const sliding = { ...still, motion: CLOSE_UP_MOTION_MAX + 10 }
        expect(run(AUTO_CAPTURE_INITIAL, 0, Array(12).fill(sliding)).fires).toEqual([])
        const unknown = { ...still, motion: null }
        expect(run(AUTO_CAPTURE_INITIAL, 0, Array(12).fill(unknown)).fires).toEqual([])
    })

    it("condição que cai zera a contagem", () => {
        // Sem a queda, sairia em 700 ms; a queda em 400 ms recomeça a contagem em 500 ms e a foto sai em 1100 ms.
        const result = run(AUTO_CAPTURE_INITIAL, 0, [good, good, good, good, bad, good, good, good, good, good, good])
        expect(result.fires).toEqual([])
        expect(result.holding).toBe(true)
        expect(run(result.state, 1100, [good]).fires).toEqual([1100])
    })

    it("objeto mexendo (IoU baixa) não conta como parado", () => {
        const moving = Array.from({ length: 12 }, (_, i) => ({ rect: square(0.5, 0.1 + (i % 2) * 0.2, 0.25), good: true }))
        expect(run(AUTO_CAPTURE_INITIAL, 0, moving).fires).toEqual([])
    })

    it("depois do disparo, não repete com o mesmo objeto parado na mira", () => {
        const first = run(AUTO_CAPTURE_INITIAL, 0, Array(8).fill(good))
        expect(first.fires).toHaveLength(1)
        expect(first.state.armed).toBe(false)
        expect(run(first.state, 800, Array(20).fill(good)).fires).toEqual([])
    })

    it(`rearma quando o objeto sai da mira por ${REARM_ABSENCE_MS} ms e volta`, () => {
        const fired = run(AUTO_CAPTURE_INITIAL, 0, Array(8).fill(good)).state
        // Sumiço curto (200 ms) não rearma.
        const blink = run(fired, 800, [gone, gone, ...Array(10).fill(good)])
        expect(blink.fires).toEqual([])
        const away = run(fired, 800, [gone, gone, gone, gone, gone, ...Array(9).fill(good)])
        expect(away.fires).toHaveLength(1)
    })

    it("rearma quando a mira passa para outro objeto", () => {
        const fired = run(AUTO_CAPTURE_INITIAL, 0, Array(8).fill(good)).state
        const other = { rect: square(0.3, 0.05, 0.05), good: true }
        expect(run(fired, 800, Array(9).fill(other)).fires).toHaveLength(1)
    })

    it("sem objeto não arma contagem nem dispara", () => {
        const result = run(AUTO_CAPTURE_INITIAL, 0, Array(12).fill(gone))
        expect(result.fires).toEqual([])
        expect(result.holding).toBe(false)
    })
})
