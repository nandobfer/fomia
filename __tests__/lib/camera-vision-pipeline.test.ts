import { describe, expect, it } from "vitest"
import { analyzeFrame } from "@/lib/camera-vision/analyze"
import { AUTO_CAPTURE_INITIAL, AUTO_HOLD_MS, autoCaptureStep, framingIssue, type AutoCaptureState } from "@/lib/camera-vision/framing"

/**
 * Da análise no worker à decisão de disparo, com quadros sintéticos de uma nota de perto (máscara cobrindo a tela,
 * poucas linhas escuras sobre papel claro): deslizando pela nota não dispara; a mesma nota parada é capturada.
 */

const W = 160
const H = 90
// Uma linha s� de 2 px em 90: no quadro inteiro, o deslizamento mudaria menos de 8 tons em m�dia.
const LINES = [40]
/** Quadro RGBA da nota com as linhas deslocadas `offset` px e um ruído leve que muda a cada quadro. */
function frame(offset: number, seed: number) {
    const rgba = new Uint8ClampedArray(W * H * 4)
    for (let y = 0; y < H; y++) {
        for (let x = 0; x < W; x++) {
            const ink = LINES.some((line) => y - offset >= line && y - offset < line + 2)
            const value = (ink ? 40 : 190) + ((x * 7 + y * 3 + seed) % 5) - 2
            rgba.set([value, value, value, 255], (y * W + x) * 4)
        }
    }
    return rgba
}
const FULL_MASK = new Float32Array(W * H).fill(1)

/** Uma sequência de quadros a cada 100 ms, como o worker os analisa (com o quadro anterior), até a decisão. */
function decide(offsets: readonly number[]) {
    let previousGray: Float32Array | null = null
    let state: AutoCaptureState = AUTO_CAPTURE_INITIAL
    const fires: number[] = []
    offsets.forEach((offset, index) => {
        const { observation, gray } = analyzeFrame({ mask: FULL_MASK, maskWidth: W, maskHeight: H, rgba: frame(offset, index), width: W, height: H, withQuad: true, previousGray })
        previousGray = gray
        const { region } = observation
        expect(region?.closeUp).toBe(true)
        const now = index * 100
        const step = autoCaptureStep(state, { now, observation: { rect: region?.rect ?? null, good: framingIssue(observation) === null, closeUp: true, motion: observation.motion } })
        state = step.state
        if (step.fire) fires.push(now)
    })
    return fires
}

describe("nota de perto, da análise ao disparo", () => {
    it("deslizando pela nota (as linhas mudam de lugar a cada quadro): não dispara", () => {
        expect(decide(Array.from({ length: 15 }, (_, i) => i * 5))).toEqual([])
    })

    it("a mesma nota parada (só ruído do sensor): dispara depois da janela", () => {
        expect(decide(Array(10).fill(0))).toEqual([100 + AUTO_HOLD_MS])
    })
})
