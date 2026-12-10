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
    /** Tom do ponto (0–255) com a página deslocada `offset` px na horizontal (ou vertical, conforme a página). */
    tone: (x: number, y: number, offset: number) => number
}

const PAPER = 190
const inked = (ink: (x: number, y: number, offset: number) => boolean, tone = 40) => (x: number, y: number, offset: number) => (ink(x, y, offset) ? tone : PAPER)

/** Uma linha só de 2 px em 90: no quadro inteiro, o deslizamento mudaria menos de 8 tons em média. */
const ONE_LINE: Page = { width: 160, height: 90, tone: inked((_x, y, offset) => y - offset >= 40 && y - offset < 42) }
/** Um traço de 28×2 px num quadro de 320×180: bem menos de 0,5% dos pixels com detalhe. */
const TINY_TRACE: Page = { width: 320, height: 180, tone: inked((x, y, offset) => x - offset >= 140 && x - offset < 168 && y >= 90 && y < 92) }
/** Traço fino e mais comprido (84×1 px, tom 46) em 320×240: andando ao longo de si mesmo, só as pontas mudam. */
const THIN_TRACE: Page = { width: 320, height: 240, tone: inked((x, y, offset) => x - offset >= 100 && x - offset < 184 && y === 121, 46) }
/** Traço longo de baixo contraste (200×1 px, tom 140) em 320×160: deslizando, só 4 amostras das pontas mudam. */
const LONG_FAINT_TRACE: Page = { width: 320, height: 160, tone: inked((x, y, offset) => x - offset >= 60 && x - offset < 260 && y === 81, 140) }
/** Traço longo (200×1 px) de 50 tons no centro com pontas graduais (até 4 tons por pixel): nenhuma ponta abrupta. */
const GRADUAL_TRACE: Page = {
    width: 320,
    height: 160,
    tone: (x, y, offset) => (y === 81 ? PAPER - Math.min(50, Math.max(0, Math.min(x - offset - 60, 260 - (x - offset)) * 4)) : PAPER),
}
/** O traço fino de 84×1 px junto à borda de cima (linha y=3) de um quadro de 320×160: todo o detalhe fica na borda. */
const EDGE_TRACE: Page = { width: 320, height: 160, tone: inked((x, y, offset) => x - offset >= 100 && x - offset < 184 && y === 3, 46) }
/**
 * Embalagem de perto com o detalhe só na borda: uma linha escura vertical na coluna x=3 (deslocada `offset` px) e um
 * degradê suave no topo.
 */
const EDGE_DETAIL: Page = { width: 320, height: 160, tone: (x, y, offset) => 120 - 7 * Math.min(Math.floor(y / 2), 4) - (x === 3 + offset ? 80 : 0) }
/** Embalagem alta (144×320) com faixas verticais de 4 px nos tons 144 e 192. */
const TALL_STRIPES: Page = { width: 144, height: 320, tone: (x) => (Math.floor((x + 1000) / 4) % 2 ? 192 : 144) }
/** Embalagem com faixas verticais regulares (4 px, tons `low` e 192): textura que alinha igual a cada período. */
const stripes = (low: number): Page => ({ width: 320, height: 180, tone: (x, _y, offset) => (Math.floor((x - offset + 1000) / 4) % 2 ? 192 : low) })

/** Ruído do sensor (±2 tons) pseudoaleatório, diferente a cada quadro e sem padrão que se alinhe por deslocamento. */
function sensorNoise(x: number, y: number, seed: number) {
    let h = (x * 374761393 + y * 668265263 + seed * 2147483647) | 0
    h = Math.imul(h ^ (h >>> 13), 1274126177)
    return (((h ^ (h >>> 16)) >>> 0) % 5) - 2
}

/** Quadro RGBA da página com o ruído do sensor daquele quadro. */
function frame(page: Page, offset: number, seed: number, exposure = 0) {
    const rgba = new Uint8ClampedArray(page.width * page.height * 4)
    for (let y = 0; y < page.height; y++) {
        for (let x = 0; x < page.width; x++) {
            const value = page.tone(x, y, offset) + exposure + sensorNoise(x, y, seed)
            rgba.set([value, value, value, 255], (y * page.width + x) * 4)
        }
    }
    return rgba
}

/**
 * Uma sequência de quadros a cada 100 ms, como o worker os analisa (com o quadro anterior), até a decisão. `exposure`
 * soma um ajuste de tons por quadro (exposição automática oscilando).
 */
function decide(page: Page, offsets: readonly number[], exposure: (index: number) => number = () => 0) {
    const mask = new Float32Array(page.width * page.height).fill(1)
    let previousGray: Float32Array | null = null
    let state: AutoCaptureState = AUTO_CAPTURE_INITIAL
    const fires: number[] = []
    offsets.forEach((offset, index) => {
        const { observation, gray } = analyzeFrame({ mask, maskWidth: page.width, maskHeight: page.height, rgba: frame(page, offset, index, exposure(index)), width: page.width, height: page.height, withQuad: true, previousGray })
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
        expect(decide(ONE_LINE, Array.from({ length: 15 }, (_, i) => i * 3))).toEqual([])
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

    it("traço fino e comprido (84×1 px) deslizando 4 px por quadro ao longo de si mesmo: não dispara", () => {
        expect(decide(THIN_TRACE, Array.from({ length: 15 }, (_, i) => i * 4))).toEqual([])
    })

    it("o mesmo traço fino parado: dispara depois da janela", () => {
        expect(decide(THIN_TRACE, Array(10).fill(0))).toEqual([100 + AUTO_HOLD_MS])
    })
})

describe("traço longo de baixo contraste de perto, da análise ao disparo", () => {
    it("deslizando 4 px por quadro ao longo de si mesmo: não dispara", () => {
        expect(decide(LONG_FAINT_TRACE, Array.from({ length: 15 }, (_, i) => i * 4))).toEqual([])
    })

    it("parado: dispara depois da janela", () => {
        expect(decide(LONG_FAINT_TRACE, Array(10).fill(0))).toEqual([100 + AUTO_HOLD_MS])
    })
})

describe("traço longo de pontas graduais de perto, da análise ao disparo", () => {
    it("deslizando 4 px por quadro ao longo de si mesmo: não dispara", () => {
        expect(decide(GRADUAL_TRACE, Array.from({ length: 15 }, (_, i) => i * 4))).toEqual([])
    })

    it("parado: dispara depois da janela", () => {
        expect(decide(GRADUAL_TRACE, Array(10).fill(0))).toEqual([100 + AUTO_HOLD_MS])
    })
})

describe("traço fino junto à borda do quadro, da análise ao disparo", () => {
    it("deslizando 4 px por quadro: não dispara", () => {
        expect(decide(EDGE_TRACE, Array.from({ length: 15 }, (_, i) => i * 4))).toEqual([])
    })

    it("parado: dispara depois da janela", () => {
        expect(decide(EDGE_TRACE, Array(10).fill(0))).toEqual([100 + AUTO_HOLD_MS])
    })
})

describe("embalagem com detalhe só na borda e a exposição oscilando 14 tons, da análise ao disparo", () => {
    it("parada: a mudança de brilho não vira deslocamento e dispara depois da janela", () => {
        expect(decide(EDGE_DETAIL, Array(10).fill(0), (index) => (index % 2) * 14)).toEqual([100 + AUTO_HOLD_MS])
    })

    it("com a linha andando 4 px por quadro: não dispara", () => {
        expect(decide(EDGE_DETAIL, Array.from({ length: 15 }, (_, i) => i * 4), (index) => (index % 2) * 14)).toEqual([])
    })
})

describe("embalagem alta com faixas de alto contraste parada, com a exposição oscilando 14 tons", () => {
    it("nenhum deslocamento ganha por descartar amostras na borda: dispara depois da janela", () => {
        expect(decide(TALL_STRIPES, Array(10).fill(0), (index) => (index % 2) * 14)).toEqual([100 + AUTO_HOLD_MS])
    })

    it("a mesma embalagem deslizando 4 px por quadro: não dispara", () => {
        const sliding: Page = { ...TALL_STRIPES, tone: (x, y, offset) => TALL_STRIPES.tone(x - offset, y, 0) }
        expect(decide(sliding, Array.from({ length: 15 }, (_, i) => i * 4), (index) => (index % 2) * 14)).toEqual([])
    })
})

describe.each([
    ["médio contraste (160 e 192)", 160],
    ["alto contraste (144 e 192)", 144],
])("embalagem com faixas regulares de %s de perto, da análise ao disparo", (_label, low) => {
    it("tremor de 2 px (dentro da tolerância), indo e voltando: não vira deslocamento grande e dispara", () => {
        expect(decide(stripes(low), Array.from({ length: 10 }, (_, i) => (i % 2) * 2))).toEqual([100 + AUTO_HOLD_MS])
    })

    it("deslocamento real de 4 px por quadro: não dispara", () => {
        expect(decide(stripes(low), Array.from({ length: 15 }, (_, i) => i * 4))).toEqual([])
    })
})
