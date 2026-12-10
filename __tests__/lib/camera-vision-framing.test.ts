import { describe, expect, it } from "vitest"
import { AUTO_CAPTURE_INITIAL, AUTO_HOLD_MS, FRAMING_MAX_AREA, FRAMING_MIN_AREA, REARM_ABSENCE_MS, autoCaptureStep, framingIssue, rectIoU, smoothRect, type AutoCaptureState, type Observation } from "@/lib/camera-vision/framing"
import { SHARPNESS_MIN } from "@/lib/camera-vision/quality"
import type { NormRect, VisionRegion } from "@/lib/camera-vision/region"

/** Regras do enquadramento, estabilidade, suavização e a máquina do disparo automático. */

const region = (rect: NormRect, extra: Partial<VisionRegion> = {}): VisionRegion => ({ rect, coverage: rect.width * rect.height * 0.9, touchesEdge: false, closeUp: false, quad: null, ...extra })
const observation = (value: VisionRegion | null, extra: Partial<Observation> = {}): Observation => ({ region: value, sharpness: SHARPNESS_MIN * 3, exposure: { mean: 120, clipped: 0 }, ...extra })
const square = (side: number, x = (1 - side) / 2, y = (1 - side) / 2): NormRect => ({ x, y, width: side, height: side })
const RECT = square(0.6)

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
function run(state: AutoCaptureState, start: number, frames: readonly ({ rect: NormRect | null; good: boolean } | "tick")[]) {
    let current = state
    const fires: number[] = []
    let holding = false
    frames.forEach((frame, index) => {
        const now = start + index * 100
        const step = autoCaptureStep(current, frame === "tick" ? { now } : { now, observation: frame })
        current = step.state
        holding = step.holding
        if (step.fire) fires.push(now)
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

    it("o relógio dispara no fim do anel, sem esperar a próxima análise", () => {
        const counting = run(AUTO_CAPTURE_INITIAL, 0, [good, good])
        expect(counting.holding).toBe(true)
        expect(autoCaptureStep(counting.state, { now: 100 + AUTO_HOLD_MS - 1 }).fire).toBe(false)
        expect(autoCaptureStep(counting.state, { now: 100 + AUTO_HOLD_MS }).fire).toBe(true)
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
        const result = run(AUTO_CAPTURE_INITIAL, 0, [...Array(10).fill(gone), "tick", "tick"])
        expect(result.fires).toEqual([])
        expect(result.holding).toBe(false)
    })
})
