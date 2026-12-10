import { describe, expect, it } from "vitest"
import { analyzeFrame } from "@/lib/camera-vision/analyze"
import { AUTO_CAPTURE_INITIAL, AUTO_HOLD_MS, autoCaptureStep, framingIssue, type AutoCaptureState } from "@/lib/camera-vision/framing"
import { isSharp } from "@/lib/camera-vision/quality"

/**
 * Da análise no worker à decisão de disparo, com quadros sintéticos de uma nota de perto (máscara cobrindo a tela,
 * detalhe escuro sobre papel claro): deslizando pela nota não dispara; a mesma nota parada é capturada.
 */

interface Page {
    width: number
    height: number
    /** O detalhe (tinta) no ponto, com a página deslocada `offset` px. */
    ink: (x: number, y: number, offset: number) => boolean
}

/** Uma linha só de 2 px em 90: no quadro inteiro, o deslizamento mudaria menos de 8 tons em média. */
const ONE_LINE: Page = { width: 160, height: 90, ink: (_x, y, offset) => y - offset >= 40 && y - offset < 42 }
/** Um traço de 28×2 px num quadro de 320×180: bem menos de 0,5% dos pixels com detalhe. */
const TINY_TRACE: Page = { width: 320, height: 180, ink: (x, y, offset) => x - offset >= 140 && x - offset < 168 && y >= 90 && y < 92 }

/** Quadro RGBA da página com um ruído leve que muda a cada quadro. */
function frame(page: Page, offset: number, seed: number) {
    const rgba = new Uint8ClampedArray(page.width * page.height * 4)
    for (let y = 0; y < page.height; y++) {
        for (let x = 0; x < page.width; x++) {
            const value = (page.ink(x, y, offset) ? 40 : 190) + ((x * 7 + y * 3 + seed) % 5) - 2
            rgba.set([value, value, value, 255], (y * page.width + x) * 4)
        }
    }
    return rgba
}

/** Uma sequência de quadros a cada 100 ms, como o worker os analisa (com o quadro anterior), até a decisão. */
function decide(page: Page, offsets: readonly number[]) {
    const mask = new Float32Array(page.width * page.height).fill(1)
    let previousGray: Float32Array | null = null
    let state: AutoCaptureState = AUTO_CAPTURE_INITIAL
    const fires: number[] = []
    offsets.forEach((offset, index) => {
        const { observation, gray } = analyzeFrame({ mask, maskWidth: page.width, maskHeight: page.height, rgba: frame(page, offset, index), width: page.width, height: page.height, withQuad: true, previousGray })
        previousGray = gray
        const { region } = observation
        expect(region?.closeUp).toBe(true)
        expect(isSharp(observation.sharpness)).toBe(true)
        const now = index * 100
        const step = autoCaptureStep(state, { now, observation: { rect: region?.rect ?? null, good: framingIssue(observation) === null, closeUp: true, motion: observation.motion } })
        state = step.state
        if (step.fire) fires.push(now)
    })
    return fires
}

describe("nota de perto, da análise ao disparo", () => {
    it("deslizando pela nota (a linha muda de lugar a cada quadro): não dispara", () => {
        expect(decide(ONE_LINE, Array.from({ length: 15 }, (_, i) => i * 5))).toEqual([])
    })

    it("a mesma nota parada (só ruído do sensor): dispara depois da janela", () => {
        expect(decide(ONE_LINE, Array(10).fill(0))).toEqual([100 + AUTO_HOLD_MS])
    })

    it("trecho quase vazio, com um traço só (menos de 0,5% de detalhe) andando 4 px por quadro: não dispara", () => {
        expect(decide(TINY_TRACE, Array.from({ length: 15 }, (_, i) => i * 4))).toEqual([])
    })

    it("o mesmo trecho com o traço parado: dispara depois da janela", () => {
        expect(decide(TINY_TRACE, Array(10).fill(0))).toEqual([100 + AUTO_HOLD_MS])
    })
})
