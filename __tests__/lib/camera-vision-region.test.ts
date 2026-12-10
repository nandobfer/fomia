import { describe, expect, it } from "vitest"
import { CLOSE_UP_COVERAGE, componentAtCenter, maskThreshold, regionFromMask } from "@/lib/camera-vision/region"

/** Máscara do segmentador → objeto sob a mira: componente do centro, cobertura, borda, foto de perto e os 4 cantos. */

const W = 100
const H = 100
const mask = (inside: (x: number, y: number) => boolean, on = 1, off = 0) => {
    const data = new Float32Array(W * H)
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) data[y * W + x] = inside(x + 0.5, y + 0.5) ? on : off
    return data
}
const box = (x0: number, y0: number, x1: number, y1: number) => (x: number, y: number) => x >= x0 && x < x1 && y >= y0 && y < y1
/** Retângulo girado `angle` radianos em torno do centro (50, 50). */
const rotated = (width: number, height: number, angle: number) => (x: number, y: number) => {
    const dx = x - 50
    const dy = y - 50
    const u = dx * Math.cos(-angle) - dy * Math.sin(-angle)
    const v = dx * Math.sin(-angle) + dy * Math.cos(-angle)
    return Math.abs(u) <= width / 2 && Math.abs(v) <= height / 2
}

describe("componente sob a mira", () => {
    it("pega só o objeto que contém o centro e ignora outro objeto", () => {
        const data = mask((x, y) => box(30, 30, 70, 70)(x, y) || box(80, 0, 100, 20)(x, y))
        const component = componentAtCenter(data, W, H)
        expect(component).toMatchObject({ area: 1600, minX: 30, maxX: 69, minY: 30, maxY: 69 })
        expect(component!.pixels[5 * W + 90]).toBe(0)
    })

    it("centro fora do objeto: nenhum reconhecimento", () => {
        expect(regionFromMask(mask(box(0, 0, 30, 30)), W, H)).toBeNull()
        expect(regionFromMask(new Float32Array(W * H), W, H)).toBeNull()
    })

    it("máscara menor que o quadro não é lida", () => {
        expect(componentAtCenter(new Float32Array(10), W, H)).toBeNull()
    })
})

describe("região do objeto", () => {
    it("retângulo normalizado, cobertura e sem encostar na borda", () => {
        const region = regionFromMask(mask(box(20, 25, 80, 75)), W, H)
        expect(region).toMatchObject({ rect: { x: 0.2, y: 0.25, width: 0.6, height: 0.5 }, touchesEdge: false, closeUp: false, quad: null })
        expect(region!.coverage).toBeCloseTo(0.3, 5)
    })

    it("objeto encostado na borda", () => {
        expect(regionFromMask(mask(box(0, 30, 60, 70)), W, H)!.touchesEdge).toBe(true)
        expect(regionFromMask(mask(box(30, 30, 70, 100)), W, H)!.touchesEdge).toBe(true)
    })

    it(`foto de perto: cobrindo ${CLOSE_UP_COVERAGE * 100}% ou mais, vale a área visível inteira`, () => {
        const region = regionFromMask(mask(box(0, 0, 100, 95)), W, H)
        expect(region).toMatchObject({ closeUp: true, rect: { x: 0, y: 0, width: 1, height: 1 }, quad: null })
        // Logo abaixo do limite, continua objeto (encostado na borda, sem foto de perto).
        expect(regionFromMask(mask(box(0, 0, 100, 85)), W, H)!.closeUp).toBe(false)
    })
})

describe("quadrilátero da nota", () => {
    it("retângulo inclinado: os 4 cantos, na ordem superior esquerdo, superior direito, inferior direito e inferior esquerdo", () => {
        const angle = 0.2
        const region = regionFromMask(mask(rotated(40, 60, angle)), W, H, true)
        const quad = region!.quad!
        expect(quad).not.toBeNull()
        const expected = [
            [-20, -30],
            [20, -30],
            [20, 30],
            [-20, 30],
        ].map(([u, v]) => ({ x: (50 + u! * Math.cos(angle) - v! * Math.sin(angle)) / W, y: (50 + u! * Math.sin(angle) + v! * Math.cos(angle)) / H }))
        quad.forEach((corner, index) => {
            expect(corner.x).toBeCloseTo(expected[index]!.x, 1)
            expect(corner.y).toBeCloseTo(expected[index]!.y, 1)
        })
    })

    it("sem pedir (produto), não calcula cantos", () => {
        expect(regionFromMask(mask(rotated(40, 60, 0.2)), W, H)!.quad).toBeNull()
    })

    it("forma sem 4 cantos confiáveis (círculo, triângulo): recorte retangular", () => {
        expect(regionFromMask(mask((x, y) => (x - 50) ** 2 + (y - 50) ** 2 <= 30 ** 2), W, H, true)!.quad).toBeNull()
        expect(regionFromMask(mask((x, y) => y >= 20 && y <= 80 && Math.abs(x - 50) <= (y - 20) / 2), W, H, true)!.quad).toBeNull()
    })
})

describe("limiar da máscara", () => {
    it("máscara 0/1 (MagicTouch clássico): 0,5", () => {
        expect(maskThreshold(mask(box(30, 30, 70, 70)))).toBe(0.5)
    })

    it("fundo em ~0,4–0,6 e objeto em 1 (Interactive Segmenter novo): separa o objeto do fundo", () => {
        const data = mask(box(30, 30, 70, 70), 1, 0)
        for (let i = 0; i < data.length; i++) if (data[i] === 0) data[i] = 0.4 + ((i * 7) % 20) / 100
        // Acima de todo o fundo (até 0,59) e abaixo do objeto.
        expect(maskThreshold(data)).toBeGreaterThan(0.59)
        expect(regionFromMask(data, W, H)).toMatchObject({ rect: { x: 0.3, y: 0.3, width: 0.4, height: 0.4 } })
    })
})
