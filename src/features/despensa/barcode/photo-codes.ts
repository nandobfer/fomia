"use client"

import { acceptableDetectedCodes } from "./gtin"
import { createCodeDetector, type CodeDetector } from "./detector"

/**
 * Leitura do código de barras numa FOTO (galeria ou câmera nativa), no aparelho, antes do upload. Tenta versões da
 * imagem em ordem até achar um código ou passar do tempo: a foto inteira, reduzida, em tons de cinza com o contraste
 * esticado, o centro ampliado 2× e girada 90°. Nunca lança nem bloqueia o envio: sem leitura (ex.: HEIC no Chrome,
 * que o navegador não decodifica), devolve `[]` e fica a leitura da IA.
 */

/** Tempo máximo gasto procurando o código numa foto. */
export const PHOTO_CODES_BUDGET_MS = 2000
/** Lado maior da versão reduzida (o decodificador perde códigos finos em fotos de 12 MP, e fica lento). */
const REDUCED_SIDE = 1600

/** Uma versão da imagem; `null` quando não dá para montá-la (ex.: sem canvas). */
export type PhotoVariant = () => Promise<ImageBitmapSource | null>

/**
 * Passa as versões pelo decodificador, em ordem, e para no primeiro código aceito (GTIN com verificador certo ou
 * Code-128). Falha de uma versão segue para a próxima; passado o tempo, para.
 */
export async function detectInVariants(variants: readonly PhotoVariant[], detector: CodeDetector, budgetMs = PHOTO_CODES_BUDGET_MS, now: () => number = () => Date.now()): Promise<string[]> {
    const deadline = now() + budgetMs
    for (const variant of variants) {
        if (now() > deadline) break
        try {
            const source = await variant()
            if (!source) continue
            const codes = acceptableDetectedCodes((await detector.detect(source)).map((code) => code.rawValue))
            if (codes.length) return codes
        } catch {
            // Versão ilegível ou decodificador que falhou: tenta a próxima.
        }
    }
    return []
}

function canvasOf(width: number, height: number): { canvas: HTMLCanvasElement; context: CanvasRenderingContext2D } | null {
    if (typeof document === "undefined") return null
    const canvas = document.createElement("canvas")
    canvas.width = Math.max(1, Math.round(width))
    canvas.height = Math.max(1, Math.round(height))
    const context = canvas.getContext("2d")
    return context ? { canvas, context } : null
}

/** Tons de cinza com o contraste esticado (o mais escuro vira preto, o mais claro, branco). */
function stretchContrast(context: CanvasRenderingContext2D, width: number, height: number): void {
    const image = context.getImageData(0, 0, width, height)
    const data = image.data
    let min = 255
    let max = 0
    for (let index = 0; index < data.length; index += 4) {
        const gray = Math.round(0.299 * data[index]! + 0.587 * data[index + 1]! + 0.114 * data[index + 2]!)
        data[index] = gray
        if (gray < min) min = gray
        if (gray > max) max = gray
    }
    const range = Math.max(1, max - min)
    for (let index = 0; index < data.length; index += 4) {
        const value = Math.round(((data[index]! - min) * 255) / range)
        data[index] = value
        data[index + 1] = value
        data[index + 2] = value
    }
    context.putImageData(image, 0, 0)
}

/** Versões da foto, na ordem em que são tentadas. */
export function photoVariants(bitmap: ImageBitmap): PhotoVariant[] {
    const scale = Math.min(1, REDUCED_SIDE / Math.max(bitmap.width, bitmap.height))
    const width = bitmap.width * scale
    const height = bitmap.height * scale
    return [
        async () => bitmap,
        async () => {
            if (scale >= 1) return null
            const target = canvasOf(width, height)
            if (!target) return null
            target.context.drawImage(bitmap, 0, 0, target.canvas.width, target.canvas.height)
            return target.canvas
        },
        async () => {
            const target = canvasOf(width, height)
            if (!target) return null
            target.context.drawImage(bitmap, 0, 0, target.canvas.width, target.canvas.height)
            stretchContrast(target.context, target.canvas.width, target.canvas.height)
            return target.canvas
        },
        async () => {
            // Centro (metade de cada lado) ampliado 2×: código pequeno no meio da foto.
            const cropWidth = bitmap.width / 2
            const cropHeight = bitmap.height / 2
            const zoom = Math.min(2, REDUCED_SIDE / Math.max(cropWidth, cropHeight))
            const target = canvasOf(cropWidth * zoom, cropHeight * zoom)
            if (!target) return null
            target.context.drawImage(bitmap, bitmap.width / 4, bitmap.height / 4, cropWidth, cropHeight, 0, 0, target.canvas.width, target.canvas.height)
            return target.canvas
        },
        async () => {
            // Girada 90°: código de barras torto ou de lado (o nativo já gira; o ponyfill tenta menos ângulos).
            const target = canvasOf(height, width)
            if (!target) return null
            target.context.translate(target.canvas.width / 2, target.canvas.height / 2)
            target.context.rotate(Math.PI / 2)
            target.context.drawImage(bitmap, -width / 2, -height / 2, width, height)
            return target.canvas
        },
    ]
}

/** Códigos de barras visíveis na foto (`[]` sem leitura, sem lançar). */
export async function detectPhotoCodes(file: Blob, options: { detector?: CodeDetector; budgetMs?: number } = {}): Promise<string[]> {
    if (typeof createImageBitmap !== "function") return []
    let bitmap: ImageBitmap | null = null
    try {
        bitmap = await createImageBitmap(file)
        const detector = options.detector ?? (await createCodeDetector())
        return await detectInVariants(photoVariants(bitmap), detector, options.budgetMs)
    } catch {
        return []
    } finally {
        bitmap?.close()
    }
}
