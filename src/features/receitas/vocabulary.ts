import { comparableName } from "./basics"

/**
 * Vocabulário de ingredientes (módulo PURO) para a checagem léxica do preparo: um termo citado no texto de um passo
 * precisa casar com algum ingrediente da lista. Termos genéricos que costumam nomear o que a própria receita produz
 * ou uma categoria (carne, queijo, massa, molho, caldo, tempero), ou que também são adjetivo ("clara"), ficam de fora
 * para não recusar respostas corretas.
 * Comparação por palavra, sem acento nem caixa e no singular.
 */
export const INGREDIENT_VOCABULARY: readonly string[] = [
    // Básicos
    "agua",
    "sal",
    "oleo",
    "acucar",
    "pimenta do reino",
    // Temperos e ervas
    "alho",
    "alho poro",
    "cebola",
    "cebolinha",
    "salsinha",
    "salsa",
    "coentro",
    "cheiro verde",
    "manjericao",
    "oregano",
    "alecrim",
    "tomilho",
    "louro",
    "hortela",
    "gengibre",
    "cominho",
    "paprica",
    "curry",
    "acafrao",
    "colorau",
    "canela",
    "cravo",
    "noz moscada",
    "pimenta",
    "pimenta calabresa",
    "pimentao",
    "mostarda",
    "shoyu",
    "vinagre",
    "azeite",
    "manteiga",
    "margarina",
    "mel",
    "limao",
    // Laticínios e ovos
    "leite",
    "leite de coco",
    "leite condensado",
    "creme de leite",
    "requeijao",
    "iogurte",
    "mussarela",
    "parmesao",
    "ricota",
    "cream cheese",
    "ovo",
    "gema",
    // Grãos, farinhas e massas
    "arroz",
    "feijao",
    "lentilha",
    "grao de bico",
    "ervilha",
    "milho",
    "aveia",
    "quinoa",
    "farinha",
    "farinha de trigo",
    "farinha de mandioca",
    "farofa",
    "fuba",
    "polvilho",
    "amido de milho",
    "fermento",
    "macarrao",
    "espaguete",
    "penne",
    "lasanha",
    "pao",
    "torrada",
    "cuscuz",
    "tapioca",
    // Legumes, verduras e frutas
    "tomate",
    "batata",
    "batata doce",
    "mandioca",
    "inhame",
    "cenoura",
    "beterraba",
    "abobora",
    "abobrinha",
    "berinjela",
    "chuchu",
    "quiabo",
    "jilo",
    "pepino",
    "brocolis",
    "couve",
    "couve flor",
    "repolho",
    "alface",
    "rucula",
    "espinafre",
    "agriao",
    "cogumelo",
    "champignon",
    "palmito",
    "azeitona",
    "vagem",
    "banana",
    "maca",
    "laranja",
    "abacaxi",
    "manga",
    "morango",
    "uva",
    "coco",
    "abacate",
    "maracuja",
    "uva passa",
    // Proteínas
    "frango",
    "peito de frango",
    "coxa",
    "sobrecoxa",
    "patinho",
    "acem",
    "alcatra",
    "picanha",
    "costela",
    "linguica",
    "bacon",
    "presunto",
    "salsicha",
    "calabresa",
    "carne moida",
    "carne seca",
    "porco",
    "lombo",
    "pernil",
    "tilapia",
    "salmao",
    "atum",
    "sardinha",
    "bacalhau",
    "camarao",
    "tofu",
    // Doces e outros
    "chocolate",
    "cacau",
    "achocolatado",
    "doce de leite",
    "goiabada",
    "gelatina",
    "castanha",
    "amendoim",
    "nozes",
    "amendoa",
    "vinho",
    "cerveja",
    "extrato de tomate",
    "molho de tomate",
    "caldo de galinha",
    "caldo de carne",
    "maionese",
    "ketchup",
]

/** Palavra no singular (regras do português suficientes para nomes de ingredientes). */
export function singular(word: string): string {
    if (word.length <= 3) return word
    if (word.endsWith("oes") || word.endsWith("aes")) return `${word.slice(0, -3)}ao`
    if (word.endsWith("zes")) return word.slice(0, -2)
    if (word.endsWith("res")) return word.slice(0, -2)
    if (word.endsWith("is") && !word.endsWith("ais") && !word.endsWith("eis")) return word
    if (word.endsWith("s") && !word.endsWith("ss")) return word.slice(0, -1)
    return word
}

/** Palavras do texto, comparáveis e no singular. */
export function wordsOf(text: string): string[] {
    return comparableName(text)
        .split(/[^a-z0-9]+/)
        .filter(Boolean)
        .map(singular)
}

const TERMS = INGREDIENT_VOCABULARY.map((term) => ({ term, words: wordsOf(term) }))

const containsSequence = (words: readonly string[], sequence: readonly string[]) => words.some((_, start) => sequence.every((word, offset) => words[start + offset] === word))

/** Termos do vocabulário citados no texto (o mais longo vence: "creme de leite" e não só "leite"). */
export function mentionedTerms(text: string): string[] {
    const words = wordsOf(text)
    const found = TERMS.filter(({ words: sequence }) => containsSequence(words, sequence))
    // Um termo contido num termo maior também citado ("leite" dentro de "creme de leite") não conta sozinho, a menos que
    // apareça também fora dele.
    return found
        .filter(({ words: inner }) => {
            const longer = found.filter(({ words: outer }) => outer.length > inner.length && containsSequence(outer, inner))
            if (!longer.length) return true
            const remaining = [...words]
            for (const { words: outer } of longer) {
                for (let start = 0; start + outer.length <= remaining.length; start++) {
                    if (outer.every((word, offset) => remaining[start + offset] === word)) remaining.splice(start, outer.length, "|")
                }
            }
            return containsSequence(remaining, inner)
        })
        .map(({ term }) => term)
}

/** O termo citado casa com algum nome da lista (todas as palavras do termo aparecem, em ordem, no nome). */
export function isTermCovered(term: string, names: readonly string[]): boolean {
    const sequence = wordsOf(term)
    return names.some((name) => containsSequence(wordsOf(name), sequence))
}
