import { Types } from "mongoose"
import { RecipeGeneration } from "@/lib/db/models/RecipeGeneration"
import { RECIPE_MESSAGES, RECIPE_PROCESSING_TIMEOUT_MS } from "../constants"

/**
 * Gerações paradas: `processando` há mais de 15 min (o processo caiu ou a execução se perdeu) viram `erro` acionável
 * ("Tentar novamente"). Conferido a cada subida, na leitura e antes de um pedido novo. Usa a conexão já aberta por quem
 * chama: na subida roda DENTRO do `dbConnect()` (que espera as migrações), então não pode chamar `dbConnect()` de novo.
 */
export async function reconcileStaleRecipeGenerations(now = new Date(), userId?: string): Promise<number> {
    const result = await RecipeGeneration.updateMany(
        { ...(userId ? { userId: new Types.ObjectId(userId) } : {}), status: "processando", processandoDesde: { $lt: new Date(now.getTime() - RECIPE_PROCESSING_TIMEOUT_MS) } },
        { $set: { status: "erro", erro: RECIPE_MESSAGES.generationFailed, tentativa: null, processandoDesde: null } },
    )
    return result.modifiedCount
}
