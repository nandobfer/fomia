import { publishUserEvent } from "@/lib/pusher/channels"
import { loggerFor } from "@/lib/logger"
import { RECIPE_CHANGED_EVENT, RECIPE_GENERATION_EVENT } from "../constants"
import type { RecipeChangedEventDto, RecipeGenerationEventDto } from "../types"

/** Avisos em tempo real em `private-user-{id}` (payload mínimo: ids e estado; nada do conteúdo). Nunca lançam. */

async function publish(userId: string, event: string, payload: Record<string, unknown>) {
    try {
        await publishUserEvent(userId, event, payload)
    } catch (error) {
        loggerFor({ userId }).warn({ err: error instanceof Error ? error.message : String(error), event }, "[receitas] Aviso em tempo real não enviado")
    }
}

export const notifyGeneration = (userId: string, payload: RecipeGenerationEventDto) => publish(userId, RECIPE_GENERATION_EVENT, { ...payload })
export const notifyRecipeChanged = (userId: string, payload: RecipeChangedEventDto) => publish(userId, RECIPE_CHANGED_EVENT, { ...payload })
