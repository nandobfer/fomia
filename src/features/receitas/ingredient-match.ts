import type { PantryContentUnit, PantryPackageType } from "@/features/despensa/constants"
import { contentUnitsCompatible, convertContent, packageLabel, roundQuantity } from "@/features/despensa/units"
import { comparableName } from "./basics"
import { isTermCovered, mentionedTerms, singular, wordsOf } from "./vocabulary"

/**
 * Ligação entre o ingrediente da receita e o item da despensa (módulo PURO): as referências `{iN}` do preparo, a
 * identidade do produto vinculado e o consumo derivado da quantidade exibida.
 */

/** Referência a um ingrediente da lista no texto de um passo: `{i3}`. */
export const STEP_REF_PATTERN = /\{([^{}\s]{1,20})\}/g

export const stepRefs = (texto: string) => [...texto.matchAll(STEP_REF_PATTERN)].map((match) => match[1]!)

/** Texto do passo sem as referências (o que sobra é texto livre). */
export const stripStepRefs = (texto: string) => texto.replace(STEP_REF_PATTERN, " ")

/** Troca cada `{iN}` pelo nome do ingrediente (minúsculo no meio da frase, como escrito no começo dela). */
export function renderStepText(texto: string, names: ReadonlyMap<string, string>): string {
    return texto.replace(STEP_REF_PATTERN, (whole, id: string, offset: number) => {
        const name = names.get(id)
        if (!name) return whole
        const before = texto.slice(0, offset).trimEnd()
        const sentenceStart = before === "" || /[.!?:]$/.test(before)
        return sentenceStart ? name : name.charAt(0).toLocaleLowerCase("pt-BR") + name.slice(1)
    })
}

const STOP_WORDS = new Set(["de", "da", "do", "das", "dos", "com", "sem", "em", "e", "a", "o", "as", "os", "para", "tipo", "ao", "na", "no", "g", "kg", "mg", "ml", "l", "un", "und"])

/** Palavras que identificam o produto (sem conectivos, medidas nem números). */
const productWords = (nome: string) => wordsOf(nome).filter((word) => !STOP_WORDS.has(word) && !/\d/.test(word) && word.length > 1)

/**
 * O ingrediente é o mesmo produto do item vinculado. Com termos do vocabulário no nome do ingrediente, TODOS eles
 * precisam aparecer no nome do item, com os termos que os distinguem (o mais longo vence): "Frango desfiado" ↔ "Peito
 * de frango" passa; "Farinha de mandioca" ↔ "Farinha de trigo" e "Leite de coco" ↔ "Leite integral" não. Sem termo
 * conhecido, basta uma palavra que identifique o produto em comum. Aceito, o ingrediente passa a se chamar como o item
 * (nome canônico), para a receita mostrar exatamente o que o "Cozinhei" desconta.
 */
export function sameProduct(nome: string, itemNome: string): boolean {
    // Qualificador que muda a identidade do produto ou a compatibilidade com uma restrição ("sem lactose", "integral",
    // "diet"...) no nome do ingrediente precisa estar também no item: "Leite sem lactose" não liga a "Leite integral".
    const itemQualifiers = qualifiersOf(itemNome)
    if (qualifiersOf(nome).some((qualifier) => !itemQualifiers.includes(qualifier))) return false
    const terms = mentionedTerms(nome)
    if (terms.length) return terms.every((term) => isTermCovered(term, [itemNome]))
    const item = new Set(productWords(itemNome))
    return productWords(nome).some((word) => item.has(word))
}

/** Qualificadores de identidade (forma canônica ← variações), comparados sem acento nem caixa e no singular. */
const QUALIFIERS: readonly [string, readonly string[]][] = [
    ["sem lactose", ["sem lactose", "zero lactose", "deslactosado", "lactose free"]],
    ["sem gluten", ["sem gluten", "gluten free"]],
    ["sem acucar", ["sem acucar", "zero acucar", "diet"]],
    ["sem sal", ["sem sal", "sem sodio", "zero sodio"]],
    ["light", ["light", "reduzido"]],
    ["integral", ["integral"]],
    // Desnatado e semidesnatado são produtos diferentes ("semi desnatado" e "parcialmente desnatado" viram "semidesnatado"
    // antes da comparação).
    ["desnatado", ["desnatado"]],
    ["semidesnatado", ["semidesnatado"]],
    ["vegano", ["vegano", "vegetal", "plant based"]],
    ["organico", ["organico"]],
    ["defumado", ["defumado"]],
]

function qualifiersOf(nome: string): string[] {
    // "Semi desnatado" e "parcialmente desnatado" são semidesnatado: normalizados antes de procurar "desnatado" sozinho.
    const text = ` ${wordsOf(nome).join(" ")} `.replace(/ (semi|parcialmente) desnatado /g, " semidesnatado ")
    return QUALIFIERS.filter(([, variants]) => variants.some((variant) => text.includes(` ${wordsOf(variant).join(" ")} `))).map(([canonical]) => canonical)
}

const MEASURE_UNITS: readonly [RegExp, PantryContentUnit][] = [
    [/^(mg|miligramas?)$/, "mg"],
    [/^(g|gr|grs|gramas?)$/, "g"],
    [/^(kg|quilos?|quilogramas?)$/, "kg"],
    [/^(ml|mililitros?)$/, "ml"],
    [/^(l|litros?)$/, "l"],
    [/^(unidades?|un|und)$/, "unidade"],
]

/** Primeira palavra da medida, sem acento, caixa nem pontuação ("g." → "g", "Kg," → "kg"). */
const firstMeasureWord = (medida: string) => comparableName(medida).split(/[^a-z0-9]+/).find(Boolean) ?? ""

/** Unidade de conteúdo da medida exibida ("300 g", "g.", "1 litro", "2 unidades"); `null` para medidas caseiras. */
export function measureUnitOf(medida: string): PantryContentUnit | null {
    const first = firstMeasureWord(medida)
    return MEASURE_UNITS.find(([pattern]) => pattern.test(first))?.[1] ?? null
}

export interface PackagedItem {
    embalagem: PantryPackageType
    conteudoValor: number | null
    conteudoUnidade: PantryContentUnit | null
}

/**
 * Fração da embalagem que a quantidade exibida representa, quando a conversão é direta:
 * - medida em peso, volume ou unidades, compatível com o conteúdo do item (300 g de um pacote de 500 g = 0,6);
 * - medida igual ao tipo da embalagem ("2 latas" de um item em lata = 2).
 * `null` quando não dá para converter (medida caseira, item sem conteúdo): vale a fração informada pelo chef.
 */
export function derivedConsumption(quantidade: number | null, medida: string, item: PackagedItem): number | null {
    if (quantidade === null || quantidade <= 0) return null
    const unit = measureUnitOf(medida)
    if (unit && item.conteudoValor && item.conteudoValor > 0 && item.conteudoUnidade && contentUnitsCompatible(unit, item.conteudoUnidade)) {
        const converted = convertContent(quantidade, unit, item.conteudoUnidade)
        return converted === null ? null : roundQuantity(converted / item.conteudoValor)
    }
    const first = singular(firstMeasureWord(medida))
    const labels = [packageLabel(item.embalagem, 1), packageLabel(item.embalagem, 2)].map((label) => singular(firstMeasureWord(label)))
    if (first && labels.includes(first)) return roundQuantity(quantidade)
    return null
}
