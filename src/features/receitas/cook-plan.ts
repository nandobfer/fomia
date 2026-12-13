import { roundQuantity } from "@/features/despensa/units"
import type { RecipeContent } from "./types"

/** "Cozinhei" (módulo PURO): o desconto sugerido por item e o saldo depois do desconto. */

export interface SuggestedDiscount {
    itemId: string
    nomeItem: string
    ingredientes: string[]
    sugerido: number
}

/** Ingredientes de origem despensa agrupados por item, com o consumo somado (na ordem da receita). */
export function suggestedDiscounts(content: Pick<RecipeContent, "ingredientes">): SuggestedDiscount[] {
    const byItem = new Map<string, SuggestedDiscount>()
    for (const ingredient of content.ingredientes) {
        if (ingredient.origem !== "despensa" || !ingredient.itemId) continue
        const row = byItem.get(ingredient.itemId) ?? { itemId: ingredient.itemId, nomeItem: ingredient.nomeItem ?? ingredient.nome, ingredientes: [], sugerido: 0 }
        row.ingredientes.push(ingredient.nome)
        row.sugerido = roundQuantity(row.sugerido + (ingredient.consumoEmbalagens ?? 0))
        byItem.set(ingredient.itemId, row)
    }
    return [...byItem.values()]
}

/** Saldo depois de descontar: nunca negativo (para em 0, o item fica "Em falta"). */
export function planCookDiscount(quantidade: number, desconto: number): { depois: number; descontado: number } {
    const safe = Number.isFinite(desconto) && desconto > 0 ? desconto : 0
    const depois = Math.max(0, roundQuantity(quantidade - safe))
    return { depois, descontado: roundQuantity(quantidade - depois) }
}
