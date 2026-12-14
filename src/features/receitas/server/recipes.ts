import { DomainError } from "@/lib/api/route"
import { recordAudit } from "@/lib/audit/record"
import { dbConnect } from "@/lib/db"
import { withTransaction } from "@/lib/db/transaction"
import { Recipe, type IRecipe, type IRecipeVersion } from "@/lib/db/models/Recipe"
import { RecipeGeneration, type IRecipeGeneration } from "@/lib/db/models/RecipeGeneration"
import { escapeRegex, normalizeName } from "@/features/despensa/normalize"
import { RECIPE_MESSAGES, RECIPE_PAGE_SIZE } from "../constants"
import type { RecipeListFilters } from "../schemas"
import type { RecipeCardDto, RecipeDetailDto, RecipeListDto, RecipeVersionDto } from "../types"
import { RECIPE_AUDIT_ENTITY, oid, recipeNotFound, toCardDto, toDetailDto, toObjectId, toVersionDto } from "./dto"
import { notifyRecipeChanged } from "./events"
import { recipeChanged } from "./generations"
import { reconcileStaleRecipeGenerations } from "./reconcile"

/**
 * Livro de receitas (SOMENTE servidor). Toda consulta filtra pela dona (`userId`): receita de outra pessoa (ou id
 * inválido) responde 404, nunca 403. Não há edição manual: o conteúdo só muda pelo chef (ajuste) ou ao restaurar.
 */

const CARD_PROJECTION = { titulo: 1, atual: 1, nota: 1, cozinhadaVezes: 1, ultimaVezCozinhada: 1, restricoes: 1, createdAt: 1 } as const

/** Filtro do livro: busca por trecho do título (sem acento nem caixa), nota e restrições (todas as marcadas). */
export function recipeListFilter(userId: string, filters: RecipeListFilters): Record<string, unknown> {
    const busca = normalizeName(filters.busca)
    const nota = filters.nota === "sem" ? { nota: null } : filters.nota === "qualquer" ? {} : filters.nota === "5" ? { nota: 5 } : { nota: { $gte: Number(filters.nota) } }
    return {
        userId: oid(userId),
        ...(busca ? { tituloNormalizado: { $regex: escapeRegex(busca) } } : {}),
        ...nota,
        ...(filters.restricoes.length ? { restricoesChaves: { $all: filters.restricoes } } : {}),
    }
}

/** Ordem: "Mais recentes" ou "Mais bem avaliadas" (sem nota por último; desempate pela data e pelo id). */
export const recipeListSort = (ordem: RecipeListFilters["ordem"]): Record<string, 1 | -1> => (ordem === "avaliadas" ? { nota: -1, createdAt: -1, _id: -1 } : { createdAt: -1, _id: -1 })

export async function listRecipes(userId: string, filters: RecipeListFilters): Promise<RecipeListDto> {
    await dbConnect()
    const filter = recipeListFilter(userId, filters)
    const skip = filters.pagina * RECIPE_PAGE_SIZE
    const [rows, total] = await Promise.all([Recipe.find(filter, CARD_PROJECTION).sort(recipeListSort(filters.ordem)).skip(skip).limit(RECIPE_PAGE_SIZE).lean<IRecipe[]>(), Recipe.countDocuments(filter)])
    const itens: RecipeCardDto[] = rows.map(toCardDto)
    return { itens, total, proximaPagina: skip + itens.length < total ? filters.pagina + 1 : null }
}

async function findOwned(userId: string, id: string): Promise<IRecipe> {
    const _id = toObjectId(id)
    if (!_id) throw recipeNotFound()
    await dbConnect()
    const recipe = await Recipe.findOne({ _id, userId: oid(userId) }).lean<IRecipe>()
    if (!recipe) throw recipeNotFound()
    return recipe
}

/** Ajuste desta receita em andamento ou que falhou (o mais novo). */
async function adjustmentOf(userId: string, recipe: IRecipe): Promise<IRecipeGeneration | null> {
    const rows = await RecipeGeneration.find({ userId: oid(userId), receitaId: recipe._id }).sort({ createdAt: -1, _id: -1 }).lean<IRecipeGeneration[]>()
    return rows[0] ?? null
}

export async function getRecipe(userId: string, id: string, now = new Date()): Promise<RecipeDetailDto> {
    const recipe = await findOwned(userId, id)
    await reconcileStaleRecipeGenerations(now, userId)
    // Hora do servidor ANTES de ler o ajuste: um pedido gravado depois dela pode não ter sido visto por esta leitura.
    const lidoEm = new Date()
    return toDetailDto(recipe, await adjustmentOf(userId, recipe), lidoEm)
}

export async function getRecipeVersion(userId: string, id: string, numero: number): Promise<RecipeVersionDto> {
    const recipe = await findOwned(userId, id)
    const version = (recipe.versoes ?? []).find((row) => row.numero === numero)
    if (!version) throw new DomainError(404, "Versão não encontrada", "NOT_FOUND")
    return toVersionDto(version)
}

/**
 * "Restaurar esta versão": cria uma versão NOVA com aquele conteúdo (nada é apagado). Só vale sobre a versão atual que
 * a tela mostrava (o filtro vai na própria gravação): outra versão responde 409; ajuste em andamento, também.
 */
export async function restoreRecipeVersion(userId: string, id: string, numero: number, versaoAtual: number): Promise<RecipeDetailDto> {
    const recipe = await findOwned(userId, id)
    const source = (recipe.versoes ?? []).find((row) => row.numero === numero)
    if (!source) throw new DomainError(404, "Versão não encontrada", "NOT_FOUND")
    if (recipe.versaoAtual !== versaoAtual) throw recipeChanged()
    if (await RecipeGeneration.exists({ userId: oid(userId), receitaId: recipe._id, status: "processando" })) throw new DomainError(409, RECIPE_MESSAGES.adjustBusyRestore, "RECIPE_ADJUST_IN_PROGRESS")
    const next = versaoAtual + 1
    const version: IRecipeVersion = { numero: next, criadaEm: new Date(), origem: "restaurada", pedidoAjuste: null, restauradaDe: numero, oQueMudou: `Versão ${numero} restaurada.`, conteudo: source.conteudo }
    const updated = await Recipe.updateOne(
        { _id: recipe._id, userId: oid(userId), versaoAtual },
        { $set: { atual: source.conteudo, titulo: source.conteudo.titulo, tituloNormalizado: normalizeName(source.conteudo.titulo), versaoAtual: next }, $push: { versoes: version } },
    )
    if (!updated.matchedCount) throw recipeChanged()
    await recordAudit({ userId, entidade: RECIPE_AUDIT_ENTITY, entidadeId: id, acao: "RESTAURAR_VERSAO_RECEITA", antes: { versao: versaoAtual }, depois: { versao: next, restauradaDe: numero } })
    await notifyRecipeChanged(userId, { id, tipo: "versao" })
    return getRecipe(userId, id)
}

/**
 * Exclui a receita (todas as versões e a nota) e TODOS os pedidos ligados a ela — com falha ou em andamento — na mesma
 * transação. Um ajuste em andamento perde a tentativa: ao terminar, não grava nada (`consumeAttempt`).
 */
export async function deleteRecipe(userId: string, id: string): Promise<void> {
    const recipe = await findOwned(userId, id)
    const removed = await withTransaction(async (session) => {
        const row = await Recipe.findOneAndDelete({ _id: recipe._id, userId: oid(userId) }, { session }).lean<IRecipe>()
        if (!row) throw recipeNotFound()
        await RecipeGeneration.deleteMany({ userId: oid(userId), receitaId: recipe._id }, { session })
        return row
    })
    await recordAudit({ userId, entidade: RECIPE_AUDIT_ENTITY, entidadeId: id, acao: "EXCLUIR_RECEITA", antes: { titulo: removed.titulo, versoes: removed.versoes?.length ?? 0, nota: removed.nota ?? null, cozinhadaVezes: removed.cozinhadaVezes ?? 0 } })
    await notifyRecipeChanged(userId, { id, tipo: "excluida" })
}

/** Avaliação: uma nota por receita (1 a 5), alterável. */
export async function rateRecipe(userId: string, id: string, nota: number): Promise<RecipeCardDto> {
    const recipe = await findOwned(userId, id)
    const updated = await Recipe.findOneAndUpdate({ _id: recipe._id, userId: oid(userId) }, { $set: { nota } }, { new: true }).lean<IRecipe>()
    if (!updated) throw recipeNotFound()
    if ((recipe.nota ?? null) !== nota) await recordAudit({ userId, entidade: RECIPE_AUDIT_ENTITY, entidadeId: id, acao: "AVALIAR_RECEITA", antes: { nota: recipe.nota ?? null }, depois: { nota } })
    await notifyRecipeChanged(userId, { id, tipo: "nota" })
    return toCardDto(updated)
}
