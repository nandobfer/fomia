"use client"

import { withBasePath } from "@/lib/base-path"
import { PANTRY_BARCODE_FORMATS } from "../constants"

/**
 * Decodificador de código de barras das fotos. Usa o `BarcodeDetector` nativo quando o navegador lê EAN-13 (Chrome no
 * Android); nos outros (Safari/iOS, Firefox) carrega o ponyfill `barcode-detector` (ZXing-C++ em WASM) só quando
 * precisa, por `import()`. O `.wasm` é servido pelo próprio app (`public/vendor/zxing/`), nunca pelo CDN padrão da
 * biblioteca.
 */

export interface DetectedCode {
    rawValue: string
}

export interface CodeDetector {
    detect(source: ImageBitmapSource): Promise<DetectedCode[]>
}

interface NativeDetectorClass {
    new (options?: { formats?: string[] }): CodeDetector
    getSupportedFormats(): Promise<string[]>
}

/** Caminho do `.wasm` servido pelo app. */
export const ZXING_WASM_PATH = "/vendor/zxing/zxing_reader.wasm"

async function nativeDetector(): Promise<CodeDetector | null> {
    const Native = (globalThis as { BarcodeDetector?: NativeDetectorClass }).BarcodeDetector
    if (!Native) return null
    try {
        const supported = await Native.getSupportedFormats()
        if (!supported.includes("ean_13")) return null
        return new Native({ formats: PANTRY_BARCODE_FORMATS.filter((format) => supported.includes(format)) })
    } catch {
        return null
    }
}

let pending: Promise<CodeDetector> | null = null

/** Cria (uma vez) o decodificador: nativo, ou o ponyfill com o `.wasm` do app. */
export function createCodeDetector(): Promise<CodeDetector> {
    pending ??= (async () => {
        const native = await nativeDetector()
        if (native) return native
        const { BarcodeDetector, prepareZXingModule } = await import("barcode-detector/ponyfill")
        await prepareZXingModule({
            overrides: { locateFile: (path: string, prefix: string) => (path.endsWith(".wasm") ? withBasePath(ZXING_WASM_PATH) : prefix + path) },
            fireImmediately: true,
        })
        return new BarcodeDetector({ formats: [...PANTRY_BARCODE_FORMATS] })
    })().catch((error: unknown) => {
        pending = null
        throw error
    })
    return pending
}
