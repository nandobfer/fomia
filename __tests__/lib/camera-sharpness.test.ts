import { describe, expect, it } from "vitest"
import { SCANNER_BLUR_SCORE, focusScore } from "@/lib/camera-sharpness"

/** Nitidez da mira: barras nítidas valem mais que as mesmas borradas; imagem lisa vale 0; brilho e contraste não mudam a nota. */

const WIDTH = 160
const HEIGHT = 40

/** Imagem RGBA cinza a partir do tom de cada coluna. */
const image = (tone: (x: number) => number) => {
    const data = new Uint8ClampedArray(WIDTH * HEIGHT * 4)
    for (let y = 0; y < HEIGHT; y++) {
        for (let x = 0; x < WIDTH; x++) {
            const i = (y * WIDTH + x) * 4
            data[i] = data[i + 1] = data[i + 2] = tone(x)
            data[i + 3] = 255
        }
    }
    return { data, width: WIDTH, height: HEIGHT }
}

/** Larguras das barras em módulos (como num EAN), alternando escura e clara; 3 px por módulo. */
const MODULES = [2, 1, 3, 1, 1, 4, 2, 2, 1, 3, 2, 1, 1, 2, 4, 1, 3, 1, 2, 2, 1, 1, 3, 2]
const bars = (dark = 20, light = 230) => {
    const columns: number[] = []
    for (let k = 0; columns.length < WIDTH; k++) {
        for (let i = 0; i < MODULES[k % MODULES.length]! * 3; i++) columns.push(k % 2 === 0 ? dark : light)
    }
    return (x: number) => columns[x]!
}

/** A mesma imagem com média de 9 px na horizontal (o borrão das barras verticais fora de foco). */
const blurred = (tone: (x: number) => number) => (x: number) => {
    let sum = 0
    for (let dx = -4; dx <= 4; dx++) sum += tone(Math.min(WIDTH - 1, Math.max(0, x + dx)))
    return sum / 9
}

describe("focusScore", () => {
    it("barras nítidas valem mais que as mesmas borradas, e só as nítidas passam do limiar", () => {
        const sharp = focusScore(image(bars()))
        const soft = focusScore(image(blurred(bars())))
        expect(sharp).toBeGreaterThan(soft * 5)
        expect(sharp).toBeGreaterThan(SCANNER_BLUR_SCORE)
        expect(soft).toBeLessThan(SCANNER_BLUR_SCORE)
    })

    it("imagem uniforme (ou quase, sem contraste) vale 0", () => {
        expect(focusScore(image(() => 128))).toBe(0)
        expect(focusScore(image((x) => 128 + (x % 2)))).toBe(0)
    })

    it("não muda com o brilho nem com o contraste da cena", () => {
        const base = focusScore(image(bars(20, 120)))
        expect(focusScore(image(bars(120, 220)))).toBeCloseTo(base, 5)
        expect(focusScore(image(bars(20, 220)))).toBeCloseTo(base, 1)
    })

    it("imagem pequena demais vale 0", () => {
        expect(focusScore({ data: new Uint8ClampedArray(4 * 4), width: 2, height: 2 })).toBe(0)
    })
})
