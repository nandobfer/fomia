/**
 * Máscara do segmentador → objeto sob a mira. Tudo em coordenadas normalizadas (0–1) da área visível da prévia: o
 * quadro enviado ao modelo já é o recorte visível (cover e zoom digital descontados), então o centro (0,5; 0,5) é a mira
 * e o retângulo vale direto para a tela.
 */

export interface NormPoint {
    x: number
    y: number
}

export interface NormRect {
    x: number
    y: number
    width: number
    height: number
}

/** Cantos na ordem: superior esquerdo, superior direito, inferior direito, inferior esquerdo. */
export type Quad = readonly [NormPoint, NormPoint, NormPoint, NormPoint]

export interface VisionRegion {
    rect: NormRect
    /** Área do objeto ÷ área visível. */
    coverage: number
    touchesEdge: boolean
    /** Foto de perto: o objeto cobre quase toda a tela; vale a área visível inteira. */
    closeUp: boolean
    quad: Quad | null
}

/** Confiança mínima para o pixel ser do objeto (piso do limiar adaptativo). */
export const MASK_THRESHOLD = 0.5
/** Teto do limiar adaptativo. */
export const MASK_THRESHOLD_MAX = 0.9
/** Cobertura a partir da qual a foto é "de perto". */
export const CLOSE_UP_COVERAGE = 0.9
/** Faixa da borda (fração do lado) em que o objeto conta como encostado. */
export const EDGE_MARGIN = 0.02
/** O quadrilátero só vale se a área dele e a do objeto diferirem até isto. */
export const QUAD_AREA_TOLERANCE = 0.1
export const QUAD_MIN_ANGLE = 45
export const QUAD_MAX_ANGLE = 135
/** Lado mais curto do quadrilátero em relação ao mais longo: abaixo disto, dois cantos são o mesmo (triângulo). */
export const QUAD_MIN_SIDE_RATIO = 0.1

/**
 * Limiar da máscara pelo método de Otsu (64 faixas), entre `MASK_THRESHOLD` e `MASK_THRESHOLD_MAX`. O MagicTouch
 * clássico entrega 0 ou 1 (fica 0,5); o Interactive Segmenter novo deixa o fundo em ~0,4–0,6 e o objeto em 1.
 */
export function maskThreshold(mask: ArrayLike<number>, length = mask.length): number {
    const bins = 64
    const histogram = new Float64Array(bins)
    for (let i = 0; i < length; i++) histogram[Math.min(bins - 1, Math.max(0, Math.floor(mask[i]! * bins)))]!++
    let total = 0
    for (let i = 0; i < bins; i++) total += i * histogram[i]!
    let background = 0
    let backgroundSum = 0
    let best = 0
    let bestVariance = -1
    for (let i = 0; i < bins; i++) {
        background += histogram[i]!
        if (!background || background === length) continue
        backgroundSum += i * histogram[i]!
        const foreground = length - background
        const meanBackground = backgroundSum / background
        const meanForeground = (total - backgroundSum) / foreground
        const variance = background * foreground * (meanBackground - meanForeground) ** 2
        if (variance > bestVariance) {
            bestVariance = variance
            best = i
        }
    }
    return Math.min(MASK_THRESHOLD_MAX, Math.max(MASK_THRESHOLD, (best + 1) / bins))
}

export interface MaskComponent {
    /** 1 = pixel do componente sob a mira. */
    pixels: Uint8Array
    area: number
    minX: number
    maxX: number
    minY: number
    maxY: number
}

/** Componente conectado (vizinhança 4) que contém o centro; `null` quando o centro não é objeto. */
export function componentAtCenter(mask: ArrayLike<number>, width: number, height: number, threshold = maskThreshold(mask, width * height)): MaskComponent | null {
    if (width < 1 || height < 1 || mask.length < width * height) return null
    const cx = Math.floor(width / 2)
    const cy = Math.floor(height / 2)
    const start = cy * width + cx
    if (!(mask[start]! >= threshold)) return null
    const pixels = new Uint8Array(width * height)
    const stack = new Int32Array(width * height)
    let top = 0
    stack[top++] = start
    pixels[start] = 1
    let area = 0
    let minX = cx
    let maxX = cx
    let minY = cy
    let maxY = cy
    while (top > 0) {
        const index = stack[--top]!
        area++
        const x = index % width
        const y = (index - x) / width
        if (x < minX) minX = x
        if (x > maxX) maxX = x
        if (y < minY) minY = y
        if (y > maxY) maxY = y
        const visit = (next: number) => {
            if (pixels[next] || !(mask[next]! >= threshold)) return
            pixels[next] = 1
            stack[top++] = next
        }
        if (x > 0) visit(index - 1)
        if (x < width - 1) visit(index + 1)
        if (y > 0) visit(index - width)
        if (y < height - 1) visit(index + width)
    }
    return { pixels, area, minX, maxX, minY, maxY }
}

type Point = readonly [number, number]

const cross = (o: Point, a: Point, b: Point) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0])

/** Casca convexa (cadeia monótona), em sentido anti-horário na matemática (horário na tela, com y para baixo). */
export function convexHull(points: readonly Point[]): Point[] {
    const sorted = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1])
    if (sorted.length < 3) return sorted
    const lower: Point[] = []
    for (const point of sorted) {
        while (lower.length >= 2 && cross(lower[lower.length - 2]!, lower[lower.length - 1]!, point) <= 0) lower.pop()
        lower.push(point)
    }
    const upper: Point[] = []
    for (let i = sorted.length - 1; i >= 0; i--) {
        const point = sorted[i]!
        while (upper.length >= 2 && cross(upper[upper.length - 2]!, upper[upper.length - 1]!, point) <= 0) upper.pop()
        upper.push(point)
    }
    upper.pop()
    lower.pop()
    return lower.concat(upper)
}

export function polygonArea(points: readonly Point[]): number {
    let sum = 0
    for (let i = 0; i < points.length; i++) {
        const a = points[i]!
        const b = points[(i + 1) % points.length]!
        sum += a[0] * b[1] - b[0] * a[1]
    }
    return Math.abs(sum) / 2
}

/** Reduz um polígono convexo a 4 vértices tirando, a cada passo, o vértice cuja remoção perde menos área. */
function reduceToFour(hull: Point[]): Point[] {
    const points = [...hull]
    while (points.length > 4) {
        let best = 0
        let bestLoss = Infinity
        for (let i = 0; i < points.length; i++) {
            const loss = Math.abs(cross(points[(i - 1 + points.length) % points.length]!, points[i]!, points[(i + 1) % points.length]!)) / 2
            if (loss < bestLoss) {
                bestLoss = loss
                best = i
            }
        }
        points.splice(best, 1)
    }
    return points
}

const angleAt = (prev: Point, at: Point, next: Point) => {
    const ax = prev[0] - at[0]
    const ay = prev[1] - at[1]
    const bx = next[0] - at[0]
    const by = next[1] - at[1]
    const cos = (ax * bx + ay * by) / (Math.hypot(ax, ay) * Math.hypot(bx, by) || 1)
    return (Math.acos(Math.min(1, Math.max(-1, cos))) * 180) / Math.PI
}

/** Ordena os cantos como superior esquerdo, superior direito, inferior direito e inferior esquerdo. */
export function orderCorners<T extends { x: number; y: number }>(corners: readonly T[]): [T, T, T, T] {
    const cx = corners.reduce((sum, point) => sum + point.x, 0) / corners.length
    const cy = corners.reduce((sum, point) => sum + point.y, 0) / corners.length
    const sorted = [...corners].sort((a, b) => Math.atan2(a.y - cy, a.x - cx) - Math.atan2(b.y - cy, b.x - cx))
    let first = 0
    for (let i = 1; i < sorted.length; i++) if (sorted[i]!.x + sorted[i]!.y < sorted[first]!.x + sorted[first]!.y) first = i
    return [0, 1, 2, 3].map((offset) => sorted[(first + offset) % 4]!) as [T, T, T, T]
}

/**
 * Quadrilátero do objeto (a nota fiscal): contorno → casca convexa → 4 vértices. `null` quando os cantos não são
 * confiáveis (lado degenerado, ângulo fora de 45°–135° ou área diferente da do objeto em mais de 10%): o recorte fica
 * retangular.
 */
export function quadFromComponent(component: MaskComponent, width: number, height: number): Quad | null {
    const boundary: Point[] = []
    for (let y = component.minY; y <= component.maxY; y++) {
        let left = -1
        let right = -1
        for (let x = component.minX; x <= component.maxX; x++) {
            if (!component.pixels[y * width + x]) continue
            if (left < 0) left = x
            right = x
        }
        if (left < 0) continue
        boundary.push([left, y], [left, y + 1], [right + 1, y], [right + 1, y + 1])
    }
    const hull = convexHull(boundary)
    if (hull.length < 4) return null
    const corners = reduceToFour(hull)
    const sides = corners.map((corner, i) => Math.hypot(corners[(i + 1) % 4]![0] - corner[0], corners[(i + 1) % 4]![1] - corner[1]))
    if (Math.min(...sides) < Math.max(...sides) * QUAD_MIN_SIDE_RATIO) return null
    for (let i = 0; i < 4; i++) {
        const angle = angleAt(corners[(i + 3) % 4]!, corners[i]!, corners[(i + 1) % 4]!)
        if (angle < QUAD_MIN_ANGLE || angle > QUAD_MAX_ANGLE) return null
    }
    const area = polygonArea(corners)
    if (Math.abs(area - component.area) / component.area > QUAD_AREA_TOLERANCE) return null
    return orderCorners(corners.map(([x, y]) => ({ x: x / width, y: y / height })))
}

/** Região do objeto sob a mira; com `withQuad` (nota), tenta também os 4 cantos. */
export function regionFromMask(mask: ArrayLike<number>, width: number, height: number, withQuad = false): VisionRegion | null {
    const component = componentAtCenter(mask, width, height)
    if (!component) return null
    const coverage = component.area / (width * height)
    if (coverage >= CLOSE_UP_COVERAGE) return { rect: { x: 0, y: 0, width: 1, height: 1 }, coverage, touchesEdge: true, closeUp: true, quad: null }
    const marginX = Math.max(1, Math.round(width * EDGE_MARGIN))
    const marginY = Math.max(1, Math.round(height * EDGE_MARGIN))
    const touchesEdge = component.minX < marginX || component.minY < marginY || component.maxX >= width - marginX || component.maxY >= height - marginY
    return {
        rect: { x: component.minX / width, y: component.minY / height, width: (component.maxX - component.minX + 1) / width, height: (component.maxY - component.minY + 1) / height },
        coverage,
        touchesEdge,
        closeUp: false,
        quad: withQuad ? quadFromComponent(component, width, height) : null,
    }
}
