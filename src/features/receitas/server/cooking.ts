import { recordAudit } from "@/lib/audit/record"
import { DomainError } from "@/lib/api/route"
import { dbConnect } from "@/lib/db"
import { PantryItem, type IPantryItem } from "@/lib/db/models/PantryItem"
import { Recipe, type IRecipe } from "@/lib/db/models/Recipe"
import { withTransaction } from "@/lib/db/transaction"
import { formatPackaging } from "@/features/despensa/units"
import { RECIPE_MESSAGES } from "../constants"
import { planCookDiscount, suggestedDiscounts } from "../cook-plan"
import type { CookInput } from "../schemas"
import type { CookResultDto, CookReviewDto, RecipeContent } from "../types"
import { RECIPE_AUDIT_ENTITY, oid, recipeNotFound, toObjectId } from "./dto"
import { notifyRecipeChanged } from "./events"
import { recipeChanged } from "./generations"

/**
 * "Cozinhei esta receita" (SOMENTE servidor): a conferência com o desconto sugerido de cada item da despensa usado e
 * a confirmação, que desconta só o que a pessoa confirmou, nunca deixa saldo negativo e respeita a versão da receita
 * mostrada na conferência e a `versao` de cada item (conflito: 409, nada gravado). Básicos e compras ficam fora.
 */

/** Item alterado no meio da conferência: a transação inteira é desfeita. */
class PantryVersionConflict extends Error {}
/** A receita mudou de versão depois da conferência: a transação inteira é desfeita. */
class RecipeVersionConflict extends Error {}

async function findOwned(userId: string, id: string): Promise<IRecipe> {
    const _id = toObjectId(id)
    if (!_id) throw recipeNotFound()
    await dbConnect()
    const recipe = await Recipe.findOne({ _id, userId: oid(userId) }).lean<IRecipe>()
    if (!recipe) throw recipeNotFound()
    return recipe
}

async function itemsById(userId: string, ids: readonly string[]): Promise<Map<string, IPantryItem>> {
    const valid = ids.map(toObjectId).filter((value) => value !== null)
    const rows = valid.length ? await PantryItem.find({ userId: oid(userId), _id: { $in: valid } }).lean<IPantryItem[]>() : []
    return new Map(rows.map((row) => [String(row._id), row]))
}

/** Conferência: um item por linha (o consumo dos ingredientes do mesmo item somado), com o estado atual do item. */
export async function getCookReview(userId: string, id: string): Promise<CookReviewDto> {
    const recipe = await findOwned(userId, id)
    const suggestions = suggestedDiscounts(recipe.atual as RecipeContent)
    const items = await itemsById(
        userId,
        suggestions.map((row) => row.itemId),
    )
    const itens = suggestions.map((row) => {
        const item = items.get(row.itemId)
        if (!item) return { itemId: row.itemId, ingredientes: row.ingredientes, nome: row.nomeItem, sugerido: row.sugerido, embalagem: null, quantidadeAtual: null, exibicao: null, versao: null, indisponivel: true }
        return {
            itemId: row.itemId,
            ingredientes: row.ingredientes,
            nome: item.nome,
            sugerido: row.sugerido,
            embalagem: item.embalagem,
            quantidadeAtual: item.quantidade,
            exibicao: formatPackaging({ quantidade: item.quantidade, embalagem: item.embalagem, conteudoValor: item.conteudoValor ?? null, conteudoUnidade: item.conteudoUnidade ?? null }),
            versao: item.versao ?? 0,
            indisponivel: false,
        }
    })
    return { versaoAtual: recipe.versaoAtual, itens }
}

/**
 * Confirma o "Cozinhei": desconta os itens enviados (os desmarcados não vêm), cada um só sobre a `versao` lida, e conta
 * mais uma vez na receita — tudo numa transação. Item que saiu da despensa fica fora (avisado na resposta).
 */
export async function cookRecipe(userId: string, id: string, input: CookInput, now = new Date()): Promise<CookResultDto> {
    const recipe = await findOwned(userId, id)
    // A conferência era de outra versão (restaurada ou ajustada em outra aba): nada é descontado; a tela relê.
    if (recipe.versaoAtual !== input.versaoAtual) throw recipeChanged()
    const suggestions = new Map(suggestedDiscounts(recipe.atual as RecipeContent).map((row) => [row.itemId, row]))
    const allowed = new Set(suggestions.keys())
    const requested = input.itens.filter((row) => allowed.has(row.itemId))
    if (requested.length !== input.itens.length) throw new DomainError(400, "Um dos itens não é ingrediente da despensa nesta receita.", "COOK_ITEM_UNKNOWN")
    if (new Set(requested.map((row) => row.itemId)).size !== requested.length) throw new DomainError(400, "Item repetido na conferência.", "COOK_ITEM_REPEATED")

    const changes: { itemId: string; nome: string; antes: number; depois: number; descontado: number }[] = []
    const indisponiveis: string[] = []
    let result: { cozinhadaVezes: number; ultimaVezCozinhada: Date }
    try {
        result = await withTransaction(async (session) => {
            changes.splice(0)
            indisponiveis.splice(0)
            for (const row of requested) {
                const _id = toObjectId(row.itemId)
                const item = _id ? await PantryItem.findOne({ _id, userId: oid(userId) }, null, { session }).lean<IPantryItem>() : null
                if (!item) {
                    indisponiveis.push(suggestions.get(row.itemId)!.nomeItem)
                    continue
                }
                if ((item.versao ?? 0) !== row.versao) throw new PantryVersionConflict()
                const plan = planCookDiscount(item.quantidade, row.desconto)
                if (plan.descontado === 0) continue
                const updated = await PantryItem.updateOne({ _id: item._id, userId: oid(userId), versao: row.versao }, { $set: { quantidade: plan.depois }, $inc: { versao: 1 } }, { session })
                if (!updated.matchedCount) throw new PantryVersionConflict()
                changes.push({ itemId: row.itemId, nome: item.nome, antes: item.quantidade, depois: plan.depois, descontado: plan.descontado })
            }
            const cooked = await Recipe.findOneAndUpdate({ _id: recipe._id, userId: oid(userId), versaoAtual: input.versaoAtual }, { $inc: { cozinhadaVezes: 1 }, $set: { ultimaVezCozinhada: now } }, { new: true, session }).lean<IRecipe>()
            if (!cooked) throw (await Recipe.findOne({ _id: recipe._id, userId: oid(userId) }, null, { session }).lean<IRecipe>()) ? new RecipeVersionConflict() : recipeNotFound()
            return { cozinhadaVezes: cooked.cozinhadaVezes, ultimaVezCozinhada: cooked.ultimaVezCozinhada ?? now }
        })
    } catch (error) {
        if (error instanceof PantryVersionConflict) throw new DomainError(409, RECIPE_MESSAGES.pantryChanged, "PANTRY_CHANGED")
        if (error instanceof RecipeVersionConflict) throw recipeChanged()
        throw error
    }
    await recordAudit({ userId, entidade: RECIPE_AUDIT_ENTITY, entidadeId: id, acao: "COZINHAR_RECEITA", depois: { cozinhadaVezes: result.cozinhadaVezes, itens: changes.map(({ itemId, antes, depois, descontado }) => ({ itemId, antes, depois, descontado })), indisponiveis: indisponiveis.length } })
    await notifyRecipeChanged(userId, { id, tipo: "cozinhada" })
    return { descontados: changes.length, indisponiveis, cozinhadaVezes: result.cozinhadaVezes, ultimaVezCozinhada: result.ultimaVezCozinhada.toISOString() }
}
