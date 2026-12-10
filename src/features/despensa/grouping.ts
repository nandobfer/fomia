import { normalizeName } from "./normalize"
import type { PantryItemDto } from "./types"

/**
 * Agrupamento da lista da Minha despensa (módulo PURO). Cada item aparece uma vez, no grupo da PRIMEIRA categoria;
 * categorias que só diferem em acento ou caixa formam um grupo, com o rótulo da primeira grafia encontrada ao percorrer
 * os itens em ordem alfabética (a ordem da lista).
 */

export const NO_CATEGORY_LABEL = "Sem categoria"
/**
 * Chave do grupo dos itens sem categoria. Começa com espaço, que `normalizeName` sempre tira: não colide com nenhuma
 * categoria. Não é vazia porque o Accordion trata o valor vazio como fechado.
 */
export const NO_CATEGORY_KEY = " sem-categoria"

export interface PantryGroup {
    key: string
    label: string
    items: PantryItemDto[]
}

const compare = (a: string, b: string) => a.localeCompare(b, "pt-BR", { sensitivity: "base" }) || a.localeCompare(b, "pt-BR")

/** Grupos em ordem alfabética ("Sem categoria" no fim); itens em ordem alfabética com os "Em falta" no fim do grupo. */
export function groupPantryItems(items: readonly PantryItemDto[]): PantryGroup[] {
    const groups = new Map<string, { labels: string[]; items: PantryItemDto[] }>()
    const byName = [...items].sort((a, b) => compare(normalizeName(a.nome), normalizeName(b.nome)))
    for (const item of byName) {
        const first = item.categorias.map((value) => value.trim()).find((value) => normalizeName(value))
        const key = first ? normalizeName(first) : NO_CATEGORY_KEY
        const group = groups.get(key) ?? { labels: [], items: [] }
        if (first) group.labels.push(first)
        group.items.push(item)
        groups.set(key, group)
    }
    return [...groups.entries()]
        .map(([key, group]) => ({
            key,
            label: key === NO_CATEGORY_KEY ? NO_CATEGORY_LABEL : group.labels[0]!,
            // Estável: dentro de "tem" e de "em falta", a ordem alfabética de `byName` se mantém.
            items: [...group.items].sort((a, b) => Number(a.quantidade === 0) - Number(b.quantidade === 0)),
        }))
        .sort((a, b) => Number(a.key === NO_CATEGORY_KEY) - Number(b.key === NO_CATEGORY_KEY) || compare(a.label, b.label))
}
