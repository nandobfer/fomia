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

const localContrast = (gray: Float32Array, width: number, i: number) => Math.abs(gray[i + 1]! - gray[i]!) + Math.abs(gray[i + width]! - gray[i]!)
const hasDetail = (gray: Float32Array, width: number, i: number) => localContrast(gray, width, i) >= MOTION_DETAIL_MIN
/**
 * Contraste local (tons, meia resolução) a partir do qual o pixel entra na busca do deslocamento: acima do ruído do
 * sensor, bem abaixo do detalhe, para que as transições suaves (pontas graduais de um traço) também sirvam de
 * evidência de para onde o conteúdo andou.
 */
export const MOTION_STRUCTURE_MIN = 6

/** Deslocamentos procurados entre os dois quadros, em pixels da meia resolução (até 8 px do quadro analisado). */
export const MOTION_SEARCH_RADIUS = 4
/** Deslocamento mínimo (meia resolução) que conta como conteúdo andando: 1 px é o tremor da mão. */
export const MOTION_MIN_SHIFT = 2
/**
 * Alinhamentos com erro quadrático médio até esta fração acima do melhor (mais `MOTION_EQUIVALENT_FLOOR`) são
 * equivalentes, e vale o menor deslocamento entre eles: textura repetitiva alinha igual em vários deslocamentos e o
 * tremor não pode virar um deslocamento grande. O erro quadrático guarda toda diferença coerente, mesmo pequena (pontas
 * graduais de um traço deslizando ao longo de si mesmo), e o ruído do sensor pesa igual em todos os alinhamentos.
 */
export const MOTION_EQUIVALENT_RATIO = 0.1
export const MOTION_EQUIVALENT_FLOOR = 0.01
/**
 * Folga extra pela flutuação do ruído: o erro do ruído entre alinhamentos equivalentes varia ~√(2/N) com N amostras;
 * a folga soma `MOTION_EQUIVALENT_SPREAD / √N` do melhor (com poucas amostras, a medida fica mais tolerante).
 */
export const MOTION_EQUIVALENT_SPREAD = 4
/** Valor do movimento quando o conteúdo andou (deslocamento encontrado): o máximo da escala. */
export const MOTION_SHIFTED = 255

interface ShiftComparison {
    /** Diferença média absoluta (tons). */
    mean: number
    /**
     * Erro quadrático médio (tons²) descontada a variação uniforme de brilho (a média da diferença com sinal): a
     * exposição automática mudando entre quadros não favorece nenhum deslocamento.
     */
    squared: number
}

/**
 * `current` comparado com `previous` deslocado de (dx, dy) nos pontos dados. Fora do quadro, vale o pixel da borda mais
 * próximo (borda estendida): todos os deslocamentos comparam o mesmo conjunto de amostras, inclusive as junto da borda.
 */
function compareShift(previous: Float32Array, current: Float32Array, width: number, height: number, points: readonly number[], dx: number, dy: number): ShiftComparison {
    let sum = 0
    let signed = 0
    let squared = 0
    for (const i of points) {
        const x = i % width
        const y = (i - x) / width
        const px = Math.min(width - 1, Math.max(0, x - dx))
        const py = Math.min(height - 1, Math.max(0, y - dy))
        const diff = current[i]! - previous[py * width + px]!
        sum += Math.abs(diff)
        signed += diff
        squared += diff * diff
    }
    const offset = signed / points.length
    return { mean: sum / points.length, squared: Math.max(0, squared / points.length - offset * offset) }
}

/**
 * Movimento do conteúdo entre dois quadros analisados seguidos, só onde há detalhe (texto, bordas) em um dos dois:
 * o papel liso não dilui a medida, por menor que seja o detalhe (um traço só). Na foto de perto (nota comprida
 * deslizando), é o que mostra que a imagem mudou com a área salva sendo a tela inteira.
 *
 * Sempre procura o deslocamento que melhor alinha os quadros (até `MOTION_SEARCH_RADIUS`, meia resolução), mesmo com
 * a diferença média pequena, comparando o detalhe e a vizinhança dele pelo **erro quadrático médio, sobre o mesmo
 * conjunto de amostras** em todos os deslocamentos (fora do quadro vale a borda estendida): nenhum deslocamento ganha
 * por descartar amostras na borda, e o detalhe junto da borda continua na decisão. Entre alinhamentos equivalentes (`MOTION_EQUIVALENT_RATIO`),
 * vale o menor deslocamento. Se ele for `MOTION_MIN_SHIFT` ou
 * mais, o conteúdo andou e devolve `MOTION_SHIFTED`; senão (parado ou tremor), a diferença média nos pixels com
 * detalhe **depois de alinhar** por esse deslocamento (tons 0–255), para o tremor numa textura de alto contraste não
 * contar como movimento. `null` (inconclusivo: não conta como parado) sem anterior, com outro tamanho ou sem nenhum
 * pixel com detalhe.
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
    // A busca compara toda estrutura acima do ruído (inclusive transições suaves) com a vizinhança (3×3): só as bordas
    // de faixas regulares alinhariam com meio período.
    const structure: number[] = []
    for (let y = 0; y < b.height - 1; y++) {
        for (let x = 0; x < b.width - 1; x++) {
            const i = y * b.width + x
            if (Math.max(localContrast(a.data, b.width, i), localContrast(b.data, b.width, i)) >= MOTION_STRUCTURE_MIN) structure.push(i)
        }
    }
    const around = new Uint8Array(b.width * b.height)
    for (const i of structure) {
        const x = i % b.width
        const y = (i - x) / b.width
        for (let ny = Math.max(0, y - 1); ny <= Math.min(b.height - 1, y + 1); ny++) for (let nx = Math.max(0, x - 1); nx <= Math.min(b.width - 1, x + 1); nx++) around[ny * b.width + nx] = 1
    }
    const R = MOTION_SEARCH_RADIUS
    const region: number[] = []
    around.forEach((near, i) => near && region.push(i))
    const shifts: { dx: number; dy: number; squared: number; shift: number; length: number }[] = []
    for (let dy = -R; dy <= R; dy++) {
        for (let dx = -R; dx <= R; dx++) {
            const { squared } = compareShift(a.data, b.data, b.width, b.height, region, dx, dy)
            shifts.push({ dx, dy, squared, shift: Math.max(Math.abs(dx), Math.abs(dy)), length: Math.abs(dx) + Math.abs(dy) })
        }
    }
    const best = Math.min(...shifts.map(({ squared }) => squared))
    const [chosen] = shifts.filter(({ squared }) => squared <= best * (1 + MOTION_EQUIVALENT_RATIO + MOTION_EQUIVALENT_SPREAD / Math.sqrt(region.length)) + MOTION_EQUIVALENT_FLOOR).sort((p, q) => p.shift - q.shift || p.length - q.length)
    if (chosen!.shift >= MOTION_MIN_SHIFT) return MOTION_SHIFTED
    return compareShift(a.data, b.data, b.width, b.height, detail, chosen!.dx, chosen!.dy).mean
}

export const isSharp = (sharpness: number) => sharpness >= SHARPNESS_MIN
export const exposureOk = ({ mean, clipped }: Exposure) => mean >= EXPOSURE_MEAN_MIN && mean <= EXPOSURE_MEAN_MAX && clipped <= EXPOSURE_CLIPPED_MAX
