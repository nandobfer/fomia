import { normalizeName } from "./normalize"
import type { PantryItemDto } from "./types"

/**
 * Agrupamento da lista da Minha despensa (módulo PURO). Cada item aparece uma vez, no grupo da PRIMEIRA categoria;
 * categorias que só diferem em acento ou caixa formam um grupo, com o rótulo da primeira grafia em ordem alfabética.
 */

export const NO_CATEGORY_LABEL = "Sem categoria"
/** Chave do grupo dos itens sem categoria (não colide com nenhuma categoria normalizada, que nunca é vazia). */
export const NO_CATEGORY_KEY = ""

export interface PantryGroup {
    key: string
    label: string
    items: PantryItemDto[]
}

const compare = (a: string, b: string) => a.localeCompare(b, "pt-BR", { sensitivity: "base" }) || a.localeCompare(b, "pt-BR")

/** Grupos em ordem alfabética ("Sem categoria" no fim); itens em ordem alfabética com os "Em falta" no fim do grupo. */
export function groupPantryItems(items: readonly PantryItemDto[]): PantryGroup[] {
    const groups = new Map<string, { labels: string[]; items: PantryItemDto[] }>()
    for (const item of items) {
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
            label: key === NO_CATEGORY_KEY ? NO_CATEGORY_LABEL : [...group.labels].sort(compare)[0]!,
            items: [...group.items].sort((a, b) => Number(a.quantidade === 0) - Number(b.quantidade === 0) || compare(normalizeName(a.nome), normalizeName(b.nome))),
        }))
        .sort((a, b) => Number(a.key === NO_CATEGORY_KEY) - Number(b.key === NO_CATEGORY_KEY) || compare(a.label, b.label))
}
