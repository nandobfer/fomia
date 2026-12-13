/**
 * Rascunhos das Receitas no `localStorage`, isolados pela conta (`fomia:receitas:<userId>:…`): outra conta no mesmo
 * navegador nunca lê o texto de quem saiu. O logout apaga todos (`clearRecipeDrafts`).
 */

export const RECIPE_DRAFT_PREFIX = "fomia:receitas:"

export const recipeRequestDraftKey = (userId: string) => `${RECIPE_DRAFT_PREFIX}${userId}:pedido`
export const adjustDraftKey = (userId: string, recipeId: string) => `${RECIPE_DRAFT_PREFIX}${userId}:ajuste:${recipeId}`

/** Apaga todos os rascunhos das Receitas deste navegador (de qualquer conta). Nunca lança. */
export function clearRecipeDrafts(storage: Storage | undefined = typeof window === "undefined" ? undefined : window.localStorage): void {
    if (!storage) return
    try {
        const keys: string[] = []
        for (let index = 0; index < storage.length; index++) {
            const key = storage.key(index)
            if (key?.startsWith(RECIPE_DRAFT_PREFIX)) keys.push(key)
        }
        for (const key of keys) storage.removeItem(key)
    } catch {
        // Armazenamento bloqueado: nada a apagar.
    }
}
