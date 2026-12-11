import { validGtin } from "./barcode/gtin"
import { normalizeBarcode, normalizeName } from "./normalize"

/**
 * Depara da nota fiscal (módulo PURO): para cada item da nota, o PRIMEIRO produto mais parecido da despensa, ou nenhum.
 *
 * Ordem de prioridade:
 * 1. código de barras igual (o da linha da nota ou o que a IA leu);
 * 2. nome da nota já conhecido (o produto guarda os nomes com que apareceu nas notas);
 * 3. nome do produto: TODAS as palavras do nome do produto precisam aparecer na linha (descrição impressa ou o nome
 *    genérico que a IA deu), aceitando as abreviações típicas de nota (prefixo de 4+ letras e um dicionário curto) e
 *    ignorando medidas e números. Entre os candidatos vence o que casa mais palavras (o mais específico), depois o que tem
 *    a marca citada; empate, o primeiro em ordem alfabética.
 *
 * Sem candidato, o item fica vazio: nunca "qualquer um". "Leite integral" não casa com "LEITE DESN" (falta "integral").
 */

export interface DeparaProduct {
    id: string
    nome: string
    marca: string | null
    codigoBarras: string | null
    nomesNota: readonly string[]
}

export interface DeparaLineInput {
    descricao: string
    codigo: string | null
    /** Nome genérico que a IA deu ao item ("Leite integral"). */
    nome: string
    /** Código de barras que a IA leu para o item. */
    codigoBarras: string | null
}

/** Abreviações frequentes em nota fiscal (já sem acento). */
export const NOTA_ABBREVIATIONS: Readonly<Record<string, string>> = {
    int: "integral",
    integ: "integral",
    desn: "desnatado",
    semidesn: "semidesnatado",
    refrig: "refrigerante",
    refri: "refrigerante",
    feij: "feijao",
    acuc: "acucar",
    acu: "acucar",
    choc: "chocolate",
    bisc: "biscoito",
    biscoit: "biscoito",
    mac: "macarrao",
    macarr: "macarrao",
    marg: "margarina",
    mant: "manteiga",
    muss: "mussarela",
    mussar: "mussarela",
    queij: "queijo",
    requeij: "requeijao",
    iog: "iogurte",
    iogur: "iogurte",
    cond: "condensado",
    sab: "sabonete",
    det: "detergente",
    deterg: "detergente",
    amac: "amaciante",
    pap: "papel",
    hig: "higienico",
    farinh: "farinha",
    trig: "trigo",
    milh: "milho",
    ext: "extrato",
    tom: "tomate",
    az: "azeite",
    azeit: "azeite",
    torr: "torrado",
    moid: "moido",
    pres: "presunto",
    frang: "frango",
}

const STOPWORDS = new Set(["de", "da", "do", "das", "dos", "com", "e", "a", "o", "em", "para", "c", "s"])
/** Medidas, embalagens e números da nota: não identificam o produto. */
const MEASURE = /^(\d+([.,]\d+)?(x\d+([.,]\d+)?)?(kg|g|gr|grs|mg|ml|l|lt|lts|un|und|unid|pc|pct|cx|m|cm)?|kg|g|gr|grs|mg|ml|l|lt|lts|un|und|unid|pc|pct|cx|t\d|tp\d|n\d|nº?\d*)$/

/** Palavras significativas: sem acento nem caixa, sem medidas, números e conectivos; abreviações expandidas. */
export function deparaTokens(text: string): string[] {
    return normalizeName(text)
        .split(/[^a-z0-9]+/)
        .filter((token) => token.length > 1 && !STOPWORDS.has(token) && !MEASURE.test(token))
        .map((token) => NOTA_ABBREVIATIONS[token] ?? token)
}

const singular = (token: string) => (token.length > 3 && token.endsWith("s") ? token.slice(0, -1) : token)

/**
 * A palavra do produto aparece na linha: igual (inclusive no singular) ou abreviada na nota por um prefixo de 4+ letras
 * ("CARIOC" → "carioca"). Abreviações de 3 letras só pelo dicionário: "SAL" não vira "salsicha".
 */
export function tokenMatches(productToken: string, lineToken: string): boolean {
    const a = singular(productToken)
    const b = singular(lineToken)
    return a === b || (b.length >= 4 && a.startsWith(b))
}

/** Quantas palavras do produto aparecem na linha; `null` se faltar alguma (não é candidato). */
function coveredCount(productTokens: readonly string[], lineTokens: readonly string[]): number | null {
    if (!productTokens.length) return null
    for (const token of productTokens) if (!lineTokens.some((line) => tokenMatches(token, line))) return null
    return productTokens.length
}

interface Score {
    tier: number
    score: number
}

/**
 * Códigos da linha separados: os GTIN confiáveis (dígito verificador certo, de qualquer campo, sem repetir) e os outros
 * (código interno do varejista, Code-128). `ambiguo`: os campos trazem GTINs válidos e DIFERENTES (ex.: o GTIN impresso
 * e um código interno de 13 dígitos que por acaso fecha o verificador) — sem fonte inequívoca, nada é sugerido.
 */
function lineCodes(line: DeparaLineInput): { gtin: string | null; outros: string[]; ambiguo: boolean } {
    const codes = [normalizeBarcode(line.codigo), normalizeBarcode(line.codigoBarras)].filter((code): code is string => Boolean(code))
    const gtins = [...new Set(codes.filter((code) => validGtin(code)))]
    return { gtin: gtins.length === 1 ? gtins[0]! : null, outros: codes.filter((code) => !validGtin(code)), ambiguo: gtins.length > 1 }
}

/**
 * - GTIN da linha igual ao do produto: o mesmo produto (vence tudo).
 * - GTIN da linha e GTIN do produto diferentes: embalagens diferentes (o mesmo leite de 500 ml e de 1 L), então o
 *   produto não é sugerido nem pelo nome da nota nem pelo nome.
 * - Código que não é GTIN só casa por igualdade com um código que também não é GTIN; não é evidência contra.
 */
function scoreProduct(product: DeparaProduct, codes: ReturnType<typeof lineCodes>, descricaoNorm: string, lineSources: readonly (readonly string[])[], descricaoTokens: readonly string[]): Score | null {
    const productCode = normalizeBarcode(product.codigoBarras)
    if (productCode && validGtin(productCode)) {
        if (codes.gtin === productCode) return { tier: 3, score: 0 }
        if (codes.gtin) return null
    } else if (productCode && codes.outros.includes(productCode)) return { tier: 3, score: 0 }
    if (descricaoNorm && product.nomesNota.some((nome) => normalizeName(nome).trim() === descricaoNorm)) return { tier: 2, score: 0 }
    const productTokens = deparaTokens(product.nome)
    let best: number | null = null
    for (const source of lineSources) {
        const covered = coveredCount(productTokens, source)
        if (covered !== null && (best === null || covered > best)) best = covered
    }
    if (best === null) return null
    const marcaTokens = product.marca ? deparaTokens(product.marca) : []
    const marcaBonus = marcaTokens.length && marcaTokens.every((token) => descricaoTokens.some((line) => tokenMatches(token, line))) ? 0.5 : 0
    return { tier: 1, score: best + marcaBonus }
}

/** O primeiro produto mais parecido com o item da nota (id), ou `null` sem candidato (ou com GTINs conflitantes na linha). */
export function suggestDeparaTarget(line: DeparaLineInput, products: readonly DeparaProduct[]): string | null {
    const codes = lineCodes(line)
    if (codes.ambiguo) return null
    const descricaoNorm = normalizeName(line.descricao).trim()
    const descricaoTokens = deparaTokens(line.descricao)
    const sources = [descricaoTokens, deparaTokens(line.nome)].filter((tokens) => tokens.length > 0)
    const ordered = [...products].sort((a, b) => normalizeName(a.nome).localeCompare(normalizeName(b.nome), "pt-BR") || a.id.localeCompare(b.id))
    let winner: { id: string; score: Score } | null = null
    for (const product of ordered) {
        const score = scoreProduct(product, codes, descricaoNorm, sources, descricaoTokens)
        if (!score) continue
        if (!winner || score.tier > winner.score.tier || (score.tier === winner.score.tier && score.score > winner.score.score)) winner = { id: product.id, score }
    }
    return winner?.id ?? null
}

/**
 * Filtro do seletor de produtos: trecho do nome, da marca ou de um nome da nota (sem acento nem caixa), trecho do código
 * de barras como exibido (inclusive Code-128 com letras, sem caixa) ou os dígitos dele. Sem termo, todos.
 */
export function filterDeparaProducts<T extends DeparaProduct>(products: readonly T[], term: string): T[] {
    const query = normalizeName(term).trim()
    if (!query) return [...products]
    const digits = term.replace(/\D/g, "")
    const code = normalizeBarcode(term)?.toLowerCase() ?? null
    return products.filter((product) => {
        const productCode = normalizeBarcode(product.codigoBarras)?.toLowerCase()
        if (productCode && code && productCode.includes(code)) return true
        if (digits.length >= 3 && productCode?.includes(digits)) return true
        return [product.nome, product.marca ?? "", ...product.nomesNota].some((text) => normalizeName(text).includes(query))
    })
}
