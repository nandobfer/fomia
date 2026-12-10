import type { NormRect } from "./region"

/**
 * Qualidade do quadro reduzido enviado ao modelo: nitidez (variância do Laplaciano) e exposição, medidas só no recorte
 * do objeto (ou no quadro inteiro, sem objeto). Os limiares são de partida, calibrados na prévia.
 */

/** Variância mínima do Laplaciano (tons 0–255, quadro com ~320 px no lado maior). */
export const SHARPNESS_MIN = 40
export const EXPOSURE_MEAN_MIN = 40
export const EXPOSURE_MEAN_MAX = 215
/** Fração máxima de pixels estourados (≥ 250). */
export const EXPOSURE_CLIPPED_MAX = 0.15

export interface Exposure {
    mean: number
    clipped: number
}

/** Tons de cinza (luma BT.601) de um RGBA. */
export function toGray(rgba: ArrayLike<number>, width: number, height: number): Float32Array {
    const gray = new Float32Array(width * height)
    for (let i = 0; i < gray.length; i++) gray[i] = 0.299 * rgba[i * 4]! + 0.587 * rgba[i * 4 + 1]! + 0.114 * rgba[i * 4 + 2]!
    return gray
}

interface PixelBox {
    x0: number
    y0: number
    x1: number
    y1: number
}

function boxOf(width: number, height: number, rect?: NormRect | null): PixelBox {
    if (!rect) return { x0: 0, y0: 0, x1: width, y1: height }
    const x0 = Math.max(0, Math.floor(rect.x * width))
    const y0 = Math.max(0, Math.floor(rect.y * height))
    return { x0, y0, x1: Math.min(width, Math.max(x0 + 1, Math.ceil((rect.x + rect.width) * width))), y1: Math.min(height, Math.max(y0 + 1, Math.ceil((rect.y + rect.height) * height))) }
}

/** Variância do Laplaciano (vizinhança 4) no recorte: alta com bordas nítidas, baixa com imagem lisa ou borrada. */
export function laplacianVariance(gray: ArrayLike<number>, width: number, height: number, rect?: NormRect | null): number {
    const { x0, y0, x1, y1 } = boxOf(width, height, rect)
    let sum = 0
    let sumSq = 0
    let count = 0
    for (let y = Math.max(1, y0); y < Math.min(height - 1, y1); y++) {
        for (let x = Math.max(1, x0); x < Math.min(width - 1, x1); x++) {
            const i = y * width + x
            const value = gray[i - 1]! + gray[i + 1]! + gray[i - width]! + gray[i + width]! - 4 * gray[i]!
            sum += value
            sumSq += value * value
            count++
        }
    }
    if (!count) return 0
    const mean = sum / count
    return sumSq / count - mean * mean
}

export function exposureOf(gray: ArrayLike<number>, width: number, height: number, rect?: NormRect | null): Exposure {
    const { x0, y0, x1, y1 } = boxOf(width, height, rect)
    let sum = 0
    let clipped = 0
    let count = 0
    for (let y = y0; y < y1; y++) {
        for (let x = x0; x < x1; x++) {
            const value = gray[y * width + x]!
            sum += value
            if (value >= 250) clipped++
            count++
        }
    }
    return count ? { mean: sum / count, clipped: clipped / count } : { mean: 0, clipped: 0 }
}

/** Contraste local (diferença para o vizinho da direita e o de baixo) a partir do qual o pixel tem detalhe. */
export const MOTION_DETAIL_MIN = 24

/** Metade da resolução (média 2×2): um tremor de 1 px da mão vira meio pixel e pesa menos que o texto deslizando. */
function halve(gray: ArrayLike<number>, width: number, height: number): { data: Float32Array; width: number; height: number } {
    const w = Math.max(1, Math.floor(width / 2))
    const h = Math.max(1, Math.floor(height / 2))
    const data = new Float32Array(w * h)
    for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
            const i = 2 * y * width + 2 * x
            data[y * w + x] = (gray[i]! + gray[i + 1]! + gray[i + width]! + gray[i + width + 1]!) / 4
        }
    }
    return { data, width: w, height: h }
}

const hasDetail = (gray: Float32Array, width: number, i: number) => Math.abs(gray[i + 1]! - gray[i]!) + Math.abs(gray[i + width]! - gray[i]!) >= MOTION_DETAIL_MIN

/** Deslocamentos procurados entre os dois quadros, em pixels da meia resolução (até 8 px do quadro analisado). */
export const MOTION_SEARCH_RADIUS = 4
/** Deslocamento mínimo (meia resolução) que conta como conteúdo andando: 1 px é o tremor da mão. */
export const MOTION_MIN_SHIFT = 2
/**
 * Alinhamentos com custo até o melhor + esta folga (tons) + `MOTION_EQUIVALENT_RATIO` do melhor são equivalentes, e
 * vale o menor deslocamento entre eles: textura repetitiva (faixas) alinha igual em vários deslocamentos e o tremor
 * não pode virar um deslocamento grande. Menor que a melhora de um traço fino andando ao longo de si mesmo (só as
 * pontas mudam).
 */
export const MOTION_EQUIVALENT_COST = 0.25
export const MOTION_EQUIVALENT_RATIO = 0.05
/** Valor do movimento quando o conteúdo andou (deslocamento encontrado): o máximo da escala. */
export const MOTION_SHIFTED = 255

/** Diferença média nos pixels com detalhe entre `current` e `previous` deslocado de (dx, dy); `null` sem sobreposição. */
function shiftCost(previous: Float32Array, current: Float32Array, width: number, height: number, detail: readonly number[], dx: number, dy: number): number | null {
    let sum = 0
    let count = 0
    for (const i of detail) {
        const x = i % width
        const y = (i - x) / width
        const px = x - dx
        const py = y - dy
        if (px < 0 || py < 0 || px >= width || py >= height) continue
        sum += Math.abs(current[i]! - previous[py * width + px]!)
        count++
    }
    return count ? sum / count : null
}

/**
 * Movimento do conteúdo entre dois quadros analisados seguidos, só onde há detalhe (texto, bordas) em um dos dois:
 * o papel liso não dilui a medida, por menor que seja o detalhe (um traço só). Na foto de perto (nota comprida
 * deslizando), é o que mostra que a imagem mudou com a área salva sendo a tela inteira.
 *
 * Sempre procura o deslocamento que melhor alinha os quadros (até `MOTION_SEARCH_RADIUS`, meia resolução), mesmo com
 * a diferença no lugar pequena (um traço fino andando ao longo de si mesmo muda só as pontas), comparando o detalhe
 * e a vizinhança dele. Entre alinhamentos equivalentes (`MOTION_EQUIVALENT_COST`/`_RATIO`), vale o menor
 * deslocamento. Se ele for `MOTION_MIN_SHIFT` ou mais, o
 * conteúdo andou e devolve `MOTION_SHIFTED`; senão, a diferença média no lugar (tons 0–255). `null` (inconclusivo:
 * não conta como parado) sem anterior, com outro tamanho ou sem nenhum pixel com detalhe.
 */
export function frameMotion(previous: ArrayLike<number> | null, current: ArrayLike<number>, width: number): number | null {
    if (!previous || previous.length !== current.length || !current.length || width < 2 || current.length % width) return null
    const height = current.length / width
    if (height < 2) return null
    const a = halve(previous, width, height)
    const b = halve(current, width, height)
    const detail: number[] = []
    for (let y = 0; y < b.height - 1; y++) {
        for (let x = 0; x < b.width - 1; x++) {
            const i = y * b.width + x
            if (hasDetail(a.data, b.width, i) || hasDetail(b.data, b.width, i)) detail.push(i)
        }
    }
    if (!detail.length) return null
    const still = shiftCost(a.data, b.data, b.width, b.height, detail, 0, 0)!
    // A busca compara o detalhe com a vizinhança (3×3): só as bordas de faixas regulares alinhariam com meio período.
    const around = new Uint8Array(b.width * b.height)
    for (const i of detail) {
        const x = i % b.width
        const y = (i - x) / b.width
        for (let ny = Math.max(0, y - 1); ny <= Math.min(b.height - 1, y + 1); ny++) for (let nx = Math.max(0, x - 1); nx <= Math.min(b.width - 1, x + 1); nx++) around[ny * b.width + nx] = 1
    }
    const region: number[] = []
    around.forEach((inside, i) => inside && region.push(i))
    const costs: { cost: number; shift: number; length: number }[] = []
    for (let dy = -MOTION_SEARCH_RADIUS; dy <= MOTION_SEARCH_RADIUS; dy++) {
        for (let dx = -MOTION_SEARCH_RADIUS; dx <= MOTION_SEARCH_RADIUS; dx++) {
            const cost = shiftCost(a.data, b.data, b.width, b.height, region, dx, dy)
            if (cost !== null) costs.push({ cost, shift: Math.max(Math.abs(dx), Math.abs(dy)), length: Math.abs(dx) + Math.abs(dy) })
        }
    }
    const best = Math.min(...costs.map(({ cost }) => cost))
    const [chosen] = costs.filter(({ cost }) => cost <= best * (1 + MOTION_EQUIVALENT_RATIO) + MOTION_EQUIVALENT_COST).sort((p, q) => p.shift - q.shift || p.length - q.length)
    return chosen!.shift >= MOTION_MIN_SHIFT ? MOTION_SHIFTED : still
}

export const isSharp = (sharpness: number) => sharpness >= SHARPNESS_MIN
export const exposureOk = ({ mean, clipped }: Exposure) => mean >= EXPOSURE_MEAN_MIN && mean <= EXPOSURE_MEAN_MAX && clipped <= EXPOSURE_CLIPPED_MAX
