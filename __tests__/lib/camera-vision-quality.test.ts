import { describe, expect, it } from "vitest"
import { exposureOf, exposureOk, frameMotion, isSharp, laplacianVariance, toGray } from "@/lib/camera-vision/quality"
import { CLOSE_UP_MOTION_MAX } from "@/lib/camera-vision/framing"

/** Qualidade do quadro reduzido: nitidez (variância do Laplaciano) e exposição, no recorte do objeto. */

const W = 64
const H = 64
const gray = (value: (x: number, y: number) => number) => {
    const data = new Float32Array(W * H)
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) data[y * W + x] = value(x, y)
    return data
}
/** Listras de 4 px: bordas nítidas. */
const stripes = gray((x) => (Math.floor(x / 4) % 2 ? 230 : 30))
/** Fora de foco: o mesmo contraste, mas só com transições suaves (onda de 32 px). */
const blurred = gray((x) => 130 + 100 * Math.sin((2 * Math.PI * x) / 32))

describe("nitidez", () => {
    it("bordas nítidas têm variância alta; liso e borrado, baixa", () => {
        const sharp = laplacianVariance(stripes, W, H)
        expect(isSharp(sharp)).toBe(true)
        expect(laplacianVariance(gray(() => 128), W, H)).toBe(0)
        const soft = laplacianVariance(blurred, W, H)
        expect(soft).toBeLessThan(sharp / 10)
        expect(isSharp(soft)).toBe(false)
    })

    it("mede só no recorte do objeto", () => {
        const half = gray((x, y) => (y < H / 2 ? (Math.floor(x / 4) % 2 ? 230 : 30) : 128))
        expect(laplacianVariance(half, W, H, { x: 0, y: 0.55, width: 1, height: 0.45 })).toBe(0)
        expect(isSharp(laplacianVariance(half, W, H, { x: 0, y: 0, width: 1, height: 0.45 }))).toBe(true)
    })
})

describe("movimento do conteúdo (foto de perto)", () => {
    it("dois quadros nítidos de perto com o conteúdo deslocado: movimento alto; parado (só ruído), baixo", () => {
        // Linhas de texto (listras horizontais) deslizando 3 px, como ao correr a câmera pela nota comprida.
        const lines = (offset: number) => gray((_x, y) => (Math.floor((y + offset) / 4) % 2 ? 230 : 30))
        expect(isSharp(laplacianVariance(lines(3), W, H))).toBe(true)
        expect(frameMotion(lines(0), lines(3), W)!).toBeGreaterThan(CLOSE_UP_MOTION_MAX)
        const noisy = gray((x, y) => (Math.floor(y / 4) % 2 ? 230 : 30) + ((x * 7 + y * 3) % 5) - 2)
        expect(frameMotion(lines(0), noisy, W)!).toBeLessThanOrEqual(CLOSE_UP_MOTION_MAX)
    })

    it("texto esparso sobre papel claro: o papel liso não dilui o movimento das poucas linhas", () => {
        // 1 linha de 2 px numa página de 64 px; a média do quadro inteiro ficaria abaixo do limite.
        const page = (offset: number) => gray((_x, y) => ([30].some((line) => y - offset >= line && y - offset < line + 2) ? 30 : 200))
        let global = 0
        const a = page(0)
        const b = page(6)
        for (let i = 0; i < a.length; i++) global += Math.abs(a[i]! - b[i]!)
        expect(global / a.length).toBeLessThan(CLOSE_UP_MOTION_MAX)
        expect(frameMotion(a, b, W)!).toBeGreaterThan(CLOSE_UP_MOTION_MAX)
        // A mesma página parada, com ruído leve do sensor: continua parada.
        const still = gray((x, y) => ([30].some((line) => y >= line && y < line + 2) ? 30 : 200) + ((x * 7 + y * 3) % 5) - 2)
        expect(frameMotion(a, still, W)!).toBeLessThanOrEqual(CLOSE_UP_MOTION_MAX)
    })

    it("um traço só (bem abaixo de 0,5% do quadro) deslocado: o movimento é dele, não da média do papel", () => {
        const width = 320
        const height = 180
        const page = (offset: number) => {
            const data = new Float32Array(width * height)
            for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) data[y * width + x] = x >= 140 + offset && x < 168 + offset && y >= 90 && y < 92 ? 40 : 190
            return data
        }
        expect(frameMotion(page(0), page(4), width)!).toBeGreaterThan(CLOSE_UP_MOTION_MAX)
        expect(frameMotion(page(0), page(0), width)).toBe(0)
    })

    it("traço longo de pontas graduais com ruído do sensor: cada deslizamento de 4 px acusa movimento; parado, não", () => {
        const width = 320
        const height = 160
        const noise = (x: number, y: number, seed: number) => {
            let h = (x * 374761393 + y * 668265263 + seed * 2147483647) | 0
            h = Math.imul(h ^ (h >>> 13), 1274126177)
            return (((h ^ (h >>> 16)) >>> 0) % 5) - 2
        }
        const page = (offset: number, seed: number) => {
            const data = new Float32Array(width * height)
            for (let y = 0; y < height; y++) {
                for (let x = 0; x < width; x++) {
                    const ink = y === 81 ? Math.min(50, Math.max(0, Math.min(x - offset - 60, 260 - (x - offset)) * 4)) : 0
                    data[y * width + x] = 190 - ink + noise(x, y, seed)
                }
            }
            return data
        }
        for (let seed = 0; seed < 6; seed++) {
            expect(frameMotion(page(seed * 4, seed), page(seed * 4 + 4, seed + 1), width)!).toBeGreaterThan(CLOSE_UP_MOTION_MAX)
            expect(frameMotion(page(0, seed), page(0, seed + 1), width)!).toBeLessThanOrEqual(CLOSE_UP_MOTION_MAX)
        }
    })

    it("faixas paradas com a exposição mudando 14 tons: todos os deslocamentos comparam as mesmas amostras e o tremor/parado vence", () => {
        // Quadro pequeno: um deslocamento de 4 px nos dois eixos perderia quase metade das amostras na borda.
        const width = 32
        const tall = (exposure: number) => {
            const data = new Float32Array(width * 32)
            for (let y = 0; y < 32; y++) for (let x = 0; x < width; x++) data[y * width + x] = (Math.floor(x / 4) % 2 ? 192 : 144) + exposure
            return data
        }
        const motion = frameMotion(tall(0), tall(14), width)!
        expect(motion).toBeCloseTo(14, 5)
        expect(motion).toBeLessThanOrEqual(CLOSE_UP_MOTION_MAX)
    })

    it("sem anterior, com outro tamanho ou sem nenhum detalhe: desconhecido", () => {
        expect(frameMotion(null, stripes, W)).toBeNull()
        expect(frameMotion(new Float32Array(4), stripes, W)).toBeNull()
        expect(frameMotion(gray(() => 190), gray(() => 191), W)).toBeNull()
    })
})

describe("exposição", () => {
    it("aceita a exposição média; recusa escura e estourada", () => {
        expect(exposureOk(exposureOf(stripes, W, H))).toBe(true)
        expect(exposureOk(exposureOf(gray(() => 12), W, H))).toBe(false)
        expect(exposureOk(exposureOf(gray(() => 252), W, H))).toBe(false)
        // Brilho médio aceitável, mas 30% dos pixels estourados (reflexo forte).
        expect(exposureOk(exposureOf(gray((x) => (x < W * 0.3 ? 255 : 120)), W, H))).toBe(false)
    })

    it("tons de cinza a partir do RGBA", () => {
        expect(Array.from(toGray([255, 255, 255, 255, 0, 0, 0, 255], 2, 1)).map(Math.round)).toEqual([255, 0])
    })
})
