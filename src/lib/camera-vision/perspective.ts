/**
 * Correção de perspectiva da nota fiscal: homografia dos 4 cantos para um retângulo e amostragem bilinear, em pixels
 * do quadro em resolução cheia. Puro (sem DOM): recebe e devolve RGBA.
 */

export interface PixelPoint {
    x: number
    y: number
}

/** Matriz 3×3 (linha a linha, h33 = 1) que leva `from[i]` em `to[i]`; `null` se os pontos forem degenerados. */
export function homography(from: readonly PixelPoint[], to: readonly PixelPoint[]): number[] | null {
    const a: number[][] = []
    for (let i = 0; i < 4; i++) {
        const { x, y } = from[i]!
        const { x: u, y: v } = to[i]!
        a.push([x, y, 1, 0, 0, 0, -u * x, -u * y, u])
        a.push([0, 0, 0, x, y, 1, -v * x, -v * y, v])
    }
    // Eliminação de Gauss com pivô parcial (8 incógnitas).
    for (let col = 0; col < 8; col++) {
        let pivot = col
        for (let row = col + 1; row < 8; row++) if (Math.abs(a[row]![col]!) > Math.abs(a[pivot]![col]!)) pivot = row
        if (Math.abs(a[pivot]![col]!) < 1e-12) return null
        ;[a[col], a[pivot]] = [a[pivot]!, a[col]!]
        for (let row = 0; row < 8; row++) {
            if (row === col) continue
            const factor = a[row]![col]! / a[col]![col]!
            for (let k = col; k < 9; k++) a[row]![k]! -= factor * a[col]![k]!
        }
    }
    const h = a.map((row, i) => row[8]! / row[i]!)
    return [...h, 1]
}

export function applyHomography(h: readonly number[], { x, y }: PixelPoint): PixelPoint {
    const w = h[6]! * x + h[7]! * y + h[8]!
    return { x: (h[0]! * x + h[1]! * y + h[2]!) / w, y: (h[3]! * x + h[4]! * y + h[5]!) / w }
}

const distance = (a: PixelPoint, b: PixelPoint) => Math.hypot(a.x - b.x, a.y - b.y)

/** Tamanho do retângulo endireitado: o maior de cada par de lados opostos. */
export function warpSize([tl, tr, br, bl]: readonly [PixelPoint, PixelPoint, PixelPoint, PixelPoint]): { width: number; height: number } {
    return { width: Math.max(1, Math.round(Math.max(distance(tl, tr), distance(bl, br)))), height: Math.max(1, Math.round(Math.max(distance(tl, bl), distance(tr, br)))) }
}

export interface RgbaImage {
    data: Uint8ClampedArray
    width: number
    height: number
}

/**
 * Endireita o quadrilátero `quad` (pixels de `source`, ordem TL, TR, BR, BL) num retângulo `width`×`height`, com
 * amostragem bilinear. `null` com cantos degenerados.
 */
export function warpPerspective(source: RgbaImage, quad: readonly [PixelPoint, PixelPoint, PixelPoint, PixelPoint], width: number, height: number): RgbaImage | null {
    const target = [
        { x: 0, y: 0 },
        { x: width, y: 0 },
        { x: width, y: height },
        { x: 0, y: height },
    ]
    // Do destino para a origem: cada pixel de saída busca o seu ponto na foto.
    const h = homography(target, quad)
    if (!h) return null
    const out = new Uint8ClampedArray(width * height * 4)
    const { data, width: sw, height: sh } = source
    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
            const p = applyHomography(h, { x: x + 0.5, y: y + 0.5 })
            const fx = Math.min(sw - 1, Math.max(0, p.x - 0.5))
            const fy = Math.min(sh - 1, Math.max(0, p.y - 0.5))
            const x0 = Math.floor(fx)
            const y0 = Math.floor(fy)
            const x1 = Math.min(sw - 1, x0 + 1)
            const y1 = Math.min(sh - 1, y0 + 1)
            const dx = fx - x0
            const dy = fy - y0
            const o = (y * width + x) * 4
            for (let c = 0; c < 4; c++) {
                const top = data[(y0 * sw + x0) * 4 + c]! * (1 - dx) + data[(y0 * sw + x1) * 4 + c]! * dx
                const bottom = data[(y1 * sw + x0) * 4 + c]! * (1 - dx) + data[(y1 * sw + x1) * 4 + c]! * dx
                out[o + c] = top * (1 - dy) + bottom * dy
            }
        }
    }
    return { data: out, width, height }
}
