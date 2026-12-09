/**
 * Normalização de texto da despensa (módulo PURO). Ponto ÚNICO: a soma, a busca e o índice usam as mesmas funções.
 */

/** Nome comparável: sem acentos, minúsculas, espaços colapsados. "Feijão  Preto" → "feijao preto". */
export function normalizeName(value: string): string {
    return value
        .normalize("NFD")
        .replace(/\p{Diacritic}/gu, "")
        .toLowerCase()
        .replace(/\s+/g, " ")
        .trim()
}

/** Código de barras comparável: só os dígitos/letras, sem espaços nem traços; vazio vira `null`. */
export function normalizeBarcode(value: string | null | undefined): string | null {
    const clean = (value ?? "").replace(/[^0-9A-Za-z]/g, "")
    return clean ? clean : null
}

/** Escapa os metacaracteres para montar um `$regex` a partir de texto da pessoa (função única de escape). */
export function escapeRegex(value: string): string {
    return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
}

/** Categorias sem repetidas (comparadas sem acento nem caixa), na ordem de chegada. */
export function uniqueCategories(values: readonly string[]): string[] {
    const seen = new Set<string>()
    const out: string[] = []
    for (const raw of values) {
        const value = raw.trim()
        const key = normalizeName(value)
        if (!key || seen.has(key)) continue
        seen.add(key)
        out.push(value)
    }
    return out
}
