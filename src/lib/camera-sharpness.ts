/**
 * Nitidez da imagem da câmera: a Web não informa o estado do foco automático, então a única medida é a própria imagem.
 * `focusScore` é a variância do Laplaciano dividida pela variância dos tons (normalizada pelo contraste): não muda com
 * o brilho nem com o contraste da cena, cai quando a imagem borra. Imagem quase lisa (sem contraste) dá 0.
 */

/** Largura da amostra (px): o recorte da mira é reduzido a isso antes da medida. */
export const SHARPNESS_SAMPLE_WIDTH = 160
/** Desvio padrão mínimo dos tons para haver o que medir; abaixo disso (parede lisa, lente tampada), a nota é 0. */
export const SHARPNESS_MIN_CONTRAST = 6
/** Abaixo desta nota a imagem conta como borrada. Valor de partida, a calibrar pelo painel `?diagnostico=camera`. */
export const SCANNER_BLUR_SCORE = 0.08

/** Pixels RGBA (como o `ImageData`). */
export interface SharpnessImage {
    data: ArrayLike<number>
    width: number
    height: number
}

/** Nota de nitidez da imagem (0 = lisa ou borrada; maior = mais nítida). */
export function focusScore({ data, width, height }: SharpnessImage): number {
    if (width < 3 || height < 3) return 0
    const luma = new Float32Array(width * height)
    let sum = 0
    for (let i = 0; i < luma.length; i++) {
        const value = 0.299 * data[i * 4]! + 0.587 * data[i * 4 + 1]! + 0.114 * data[i * 4 + 2]!
        luma[i] = value
        sum += value
    }
    const mean = sum / luma.length
    let spread = 0
    for (const value of luma) spread += (value - mean) ** 2
    const variance = spread / luma.length
    if (Math.sqrt(variance) < SHARPNESS_MIN_CONTRAST) return 0
    let lapSum = 0
    let lapSquares = 0
    let count = 0
    for (let y = 1; y < height - 1; y++) {
        for (let x = 1; x < width - 1; x++) {
            const i = y * width + x
            const lap = luma[i - 1]! + luma[i + 1]! + luma[i - width]! + luma[i + width]! - 4 * luma[i]!
            lapSum += lap
            lapSquares += lap * lap
            count++
        }
    }
    const lapMean = lapSum / count
    return Math.max(0, lapSquares / count - lapMean * lapMean) / variance
}
