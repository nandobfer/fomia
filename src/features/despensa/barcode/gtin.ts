import { PANTRY_BARCODE_MAX_LENGTH, PANTRY_PHOTO_CODES_MAX } from "../constants"
import { normalizeBarcode } from "../normalize"

/**
 * Códigos de barras de produto (módulo PURO): o dígito verificador dos GTIN (EAN-8, UPC-A, EAN-13, GTIN-14 e UPC-E) e a
 * triagem dos códigos lidos nas fotos. O leitor do aparelho confere o próprio código; o que a IA "lê" na foto só vale
 * com o dígito verificador certo (ela pode errar um dígito ou inventar).
 */

/** Dígito verificador GTIN (módulo 10, pesos 3 e 1 a partir da direita) dos dígitos sem o último. */
function gtinCheckDigit(body: string): number {
    let sum = 0
    for (let index = 0; index < body.length; index += 1) {
        const digit = Number(body[body.length - 1 - index])
        sum += index % 2 === 0 ? digit * 3 : digit
    }
    return (10 - (sum % 10)) % 10
}

const checks = (code: string) => gtinCheckDigit(code.slice(0, -1)) === Number(code[code.length - 1])

/** UPC-E de 8 dígitos (sistema 0 ou 1) expandido para o UPC-A de 12 (sem conferir o verificador). */
export function expandUpcE(code: string): string | null {
    if (!/^[01]\d{7}$/.test(code)) return null
    const [system, d1, d2, d3, d4, d5, d6, check] = code.split("") as [string, string, string, string, string, string, string, string]
    let body: string
    if (d6 === "0" || d6 === "1" || d6 === "2") body = `${d1}${d2}${d6}0000${d3}${d4}${d5}`
    else if (d6 === "3") body = `${d1}${d2}${d3}00000${d4}${d5}`
    else if (d6 === "4") body = `${d1}${d2}${d3}${d4}00000${d5}`
    else body = `${d1}${d2}${d3}${d4}${d5}0000${d6}`
    return `${system}${body}${check}`
}

/** GTIN válido: só dígitos, 8, 12, 13 ou 14 deles, com o dígito verificador certo (8 dígitos: EAN-8 ou UPC-E). */
export function validGtin(value: string | null | undefined): boolean {
    const code = (value ?? "").trim()
    if (!/^\d+$/.test(code)) return false
    if (code.length === 8) {
        if (checks(code)) return true
        const expanded = expandUpcE(code)
        return expanded !== null && checks(expanded)
    }
    return (code.length === 12 || code.length === 13 || code.length === 14) && checks(code)
}

/**
 * Código lido pelo decodificador do aparelho: normalizado e até 40 caracteres. Só dígitos com o tamanho de um GTIN
 * precisa do verificador certo; o Code-128 (letras ou outro tamanho) vale como veio.
 */
export function acceptableDetectedCode(value: string | null | undefined): string | null {
    const code = normalizeBarcode(value)
    if (!code || code.length > PANTRY_BARCODE_MAX_LENGTH) return null
    if (/^\d+$/.test(code) && [8, 12, 13, 14].includes(code.length)) return validGtin(code) ? code : null
    return code
}

/** Códigos aceitos de uma foto, sem repetir, até o teto. */
export function acceptableDetectedCodes(values: readonly unknown[]): string[] {
    const out: string[] = []
    for (const value of values) {
        const code = typeof value === "string" ? acceptableDetectedCode(value) : null
        if (code && !out.includes(code)) out.push(code)
        if (out.length >= PANTRY_PHOTO_CODES_MAX) break
    }
    return out
}
