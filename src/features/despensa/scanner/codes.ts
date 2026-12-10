import { PANTRY_BARCODE_MAX_LENGTH } from "../constants"
import { normalizeBarcode } from "../normalize"

/**
 * Códigos do escaneador (módulo PURO). Todo código lido ou digitado passa por `normalizeBarcode`, o mesmo do item.
 */

/** Código lido pela câmera: dígitos e letras (Code-128 aceita letras), até 40 caracteres; fora disso, `null`. */
export function scannedCode(raw: string): string | null {
    const codigo = normalizeBarcode(raw)
    return codigo && codigo.length <= PANTRY_BARCODE_MAX_LENGTH ? codigo : null
}

/** Código digitado: só dígitos, de 8 a 14 (EAN-8 a GTIN-14). */
export function typedCode(raw: string): string | null {
    return /^\d{8,14}$/.test(raw) ? scannedCode(raw) : null
}
