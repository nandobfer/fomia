import { Types } from "mongoose"
import type { ClientSession } from "mongoose"
import { dbConnect } from "@/lib/db"
import { RecipePreference, type IRecipePreference } from "@/lib/db/models/RecipePreference"
import { RECIPE_SERVINGS_DEFAULT, type RestrictionOption } from "../constants"
import type { RecipeOptionsDto, RecipePreferencesDto } from "../types"
import { chefAgentAvailability, loadChefAgentSettings } from "./agent-settings"

/** Última escolha do pedido (restrições, porções e vencimento), lembrada para o próximo. */

/** Só as chaves que ainda existem na lista do admin, na ordem da lista. */
export const knownRestrictionKeys = (keys: readonly string[], options: readonly RestrictionOption[]) => options.filter((option) => keys.includes(option.chave)).map((option) => option.chave)

export async function loadRecipePreferences(userId: string, options: readonly RestrictionOption[]): Promise<RecipePreferencesDto> {
    await dbConnect()
    const row = await RecipePreference.findOne({ userId: new Types.ObjectId(userId) }).lean<IRecipePreference>()
    return { restricoes: knownRestrictionKeys(row?.restricoes ?? [], options), porcoes: row?.porcoes ?? RECIPE_SERVINGS_DEFAULT, priorizarVencimento: Boolean(row?.priorizarVencimento) }
}

export async function saveRecipePreferences(userId: string, prefs: RecipePreferencesDto, session?: ClientSession): Promise<void> {
    await RecipePreference.updateOne(
        { userId: new Types.ObjectId(userId) },
        { $set: { restricoes: prefs.restricoes, porcoes: prefs.porcoes, priorizarVencimento: prefs.priorizarVencimento }, $setOnInsert: { userId: new Types.ObjectId(userId) } },
        { upsert: true, ...(session ? { session } : {}) },
    )
}

/** Opções do pedido: a lista de restrições do admin, a última escolha (filtrada) e se o chef pode gerar agora. */
export async function getRecipeOptions(userId: string): Promise<RecipeOptionsDto> {
    const { settings } = await loadChefAgentSettings()
    const [preferencias, availability] = await Promise.all([loadRecipePreferences(userId, settings.restricoes), chefAgentAvailability(settings)])
    return { restricoes: settings.restricoes, preferencias, disponivel: availability.available, motivo: availability.available ? null : availability.reason }
}
