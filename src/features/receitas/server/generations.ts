import { randomUUID } from "node:crypto"
import { Types, type ClientSession } from "mongoose"
import { runAfterResponse } from "@/lib/after-response"
import { DomainError } from "@/lib/api/route"
import { recordAudit } from "@/lib/audit/record"
import { dbConnect } from "@/lib/db"
import { PantryItem, type IPantryItem } from "@/lib/db/models/PantryItem"
import { Recipe, type IRecipe, type IRecipeVersion } from "@/lib/db/models/Recipe"
import { RecipeGeneration, type IRecipeGeneration } from "@/lib/db/models/RecipeGeneration"
import { withTransaction } from "@/lib/db/transaction"
import { loggerFor } from "@/lib/logger"
import { normalizeName } from "@/features/despensa/normalize"
import { buildChefPantry } from "../agent/prompt"
import { RECIPE_MESSAGES, type RestrictionOption } from "../constants"
import { todayIso } from "../expiry"
import type { AdjustRequestInput, RecipeRequestInput } from "../schemas"
import type { RecipeContent, RecipeGenerationDto, RecipeRequest } from "../types"
import { chefAgentAvailability, loadChefAgentSettings } from "./agent-settings"
import { runChef, type ChefRunResult } from "./chef"
import { RECIPE_AUDIT_ENTITY, generationNotFound, oid, recipeNotFound, toGenerationDto, toObjectId, toRequest } from "./dto"
import { notifyGeneration } from "./events"
import { saveRecipePreferences } from "./preferences"
import { reconcileStaleRecipeGenerations } from "./reconcile"

/**
 * Pedidos ao Agente Chef (SOMENTE servidor): criar uma receita ou ajustar uma existente, em segundo plano. O pedido é
 * gravado em `processando` e a rota responde 202; o chef roda depois da resposta (`runAfterResponse`). Uma geração por
 * vez por pessoa (índice único parcial: a corrida vira 409). Só a tentativa em andamento grava o resultado.
 */

const conflict = (message: string, code: string) => new DomainError(409, message, code)
const isDuplicateKey = (error: unknown) => typeof error === "object" && error !== null && (error as { code?: number }).code === 11000
const busy = () => conflict(RECIPE_MESSAGES.generationBusy, "RECIPE_GENERATION_BUSY")
export const recipeChanged = () => conflict(RECIPE_MESSAGES.recipeChanged, "RECIPE_CHANGED")

/** A receita mudou de versão (ou saiu) enquanto o chef ajustava: a versão nova não é gravada. */
class RecipeVersionConflict extends Error {}
/** Outra tentativa assumiu (ou o pedido foi descartado): o resultado desta é descartado. */
class SupersededAttempt extends Error {}

async function assertChefAvailable() {
    const { settings } = await loadChefAgentSettings()
    const availability = await chefAgentAvailability(settings)
    if (!availability.available) throw conflict(RECIPE_MESSAGES.agentUnavailable, "RECIPE_AGENT_UNAVAILABLE")
    return settings
}

/** Restrições escolhidas com o rótulo atual (chaves removidas pelo admin ficam de fora). */
function resolveRestrictions(keys: readonly string[], options: readonly RestrictionOption[]): RestrictionOption[] {
    return options.filter((option) => keys.includes(option.chave)).map(({ chave, rotulo }) => ({ chave, rotulo }))
}

/** Gerações da pessoa (em andamento ou com falha), da mais nova para a mais antiga. */
export async function listRecipeGenerations(userId: string, now = new Date()): Promise<RecipeGenerationDto[]> {
    await dbConnect()
    await reconcileStaleRecipeGenerations(now, userId)
    const rows = await RecipeGeneration.find({ userId: oid(userId) }).sort({ createdAt: -1, _id: -1 }).lean<IRecipeGeneration[]>()
    return rows.map(toGenerationDto)
}

type NewGeneration = Omit<IRecipeGeneration, "_id" | "createdAt" | "updatedAt" | "status" | "erro" | "tentativa" | "processandoDesde">

/**
 * Reserva a geração (`processando`) e as gravações ligadas a ela (`alongside`) numa transação: se qualquer uma falhar,
 * nada fica gravado — nenhuma reserva sem execução agendada trava os próximos pedidos. A execução só é agendada
 * depois do commit (por quem chama).
 */
async function reserveGeneration(doc: NewGeneration, now: Date, alongside: (session: ClientSession) => Promise<unknown>): Promise<IRecipeGeneration> {
    const tentativa = randomUUID()
    try {
        return await withTransaction(async (session) => {
            const [created] = await RecipeGeneration.insertMany([{ ...doc, status: "processando", erro: null, tentativa, processandoDesde: now }], { session })
            await alongside(session)
            return (typeof (created as { toObject?: () => unknown }).toObject === "function" ? (created as unknown as { toObject: () => IRecipeGeneration }).toObject() : created) as IRecipeGeneration
        })
    } catch (error) {
        if (isDuplicateKey(error)) throw busy()
        throw error
    }
}

function schedule(userId: string, generation: IRecipeGeneration) {
    const id = String(generation._id)
    const tentativa = generation.tentativa!
    runAfterResponse("receitas-gerar", () => processRecipeGeneration(userId, id, tentativa))
}

/** Pedido de receita nova: 202 com o card "Gerando…"; a última escolha fica lembrada. */
export async function startRecipeGeneration(userId: string, input: RecipeRequestInput, now = new Date()): Promise<RecipeGenerationDto> {
    await dbConnect()
    const settings = await assertChefAvailable()
    await reconcileStaleRecipeGenerations(now, userId)
    const restricoes = resolveRestrictions(input.restricoes, settings.restricoes)
    const pedido: RecipeRequest = { texto: input.texto.trim(), restricoes, porcoes: input.porcoes, slider: input.slider as RecipeRequest["slider"], priorizarVencimento: input.priorizarVencimento }
    const generation = await reserveGeneration({ userId: oid(userId), tipo: "criar", receitaId: null, versaoBase: null, pedido, ajuste: null }, now, (session) =>
        saveRecipePreferences(userId, { restricoes, porcoes: input.porcoes, priorizarVencimento: input.priorizarVencimento }, session),
    )
    schedule(userId, generation)
    return toGenerationDto(generation)
}

/** Pedido de ajuste da receita que a tela mostrava (`versaoAtual`): outra versão responde 409 sem pedir nada. */
export async function startRecipeAdjustment(userId: string, recipeId: string, input: AdjustRequestInput, now = new Date()): Promise<RecipeGenerationDto> {
    const _id = toObjectId(recipeId)
    if (!_id) throw recipeNotFound()
    await dbConnect()
    const recipe = await Recipe.findOne({ _id, userId: oid(userId) }).lean<IRecipe>()
    if (!recipe) throw recipeNotFound()
    if (recipe.versaoAtual !== input.versaoAtual) throw recipeChanged()
    await assertChefAvailable()
    await reconcileStaleRecipeGenerations(now, userId)
    // O ajuste novo substitui um ajuste anterior que falhou nesta receita (o aviso dele sai da tela), na mesma transação.
    const generation = await reserveGeneration({ userId: oid(userId), tipo: "ajustar", receitaId: _id, versaoBase: recipe.versaoAtual, pedido: toRequest(recipe.pedido), ajuste: input.texto.trim() }, now, (session) =>
        RecipeGeneration.deleteMany({ userId: oid(userId), receitaId: _id, status: "erro" }, { session }),
    )
    schedule(userId, generation)
    return toGenerationDto(generation)
}

/** "Tentar novamente": refaz o mesmo pedido (no ajuste, sobre a versão atual). Só para um pedido que falhou. */
export async function retryRecipeGeneration(userId: string, id: string, now = new Date()): Promise<RecipeGenerationDto> {
    const _id = toObjectId(id)
    if (!_id) throw generationNotFound()
    await dbConnect()
    const generation = await RecipeGeneration.findOne({ _id, userId: oid(userId) }).lean<IRecipeGeneration>()
    if (!generation) throw generationNotFound()
    if (generation.status !== "erro") throw conflict(RECIPE_MESSAGES.generationNotFailed, "RECIPE_GENERATION_NOT_FAILED")
    await assertChefAvailable()
    await reconcileStaleRecipeGenerations(now, userId)
    let versaoBase: number | null = null
    if (generation.tipo === "ajustar") {
        const recipe = generation.receitaId ? await Recipe.findOne({ _id: generation.receitaId, userId: oid(userId) }).lean<IRecipe>() : null
        if (!recipe) {
            await RecipeGeneration.deleteOne({ _id, userId: oid(userId) })
            throw recipeNotFound()
        }
        versaoBase = recipe.versaoAtual
    }
    const tentativa = randomUUID()
    let updated: IRecipeGeneration | null
    try {
        updated = await RecipeGeneration.findOneAndUpdate({ _id, userId: oid(userId), status: "erro" }, { $set: { status: "processando", erro: null, tentativa, processandoDesde: now, ...(versaoBase !== null ? { versaoBase } : {}) } }, { new: true }).lean<IRecipeGeneration>()
    } catch (error) {
        if (isDuplicateKey(error)) throw busy()
        throw error
    }
    if (!updated) throw conflict(RECIPE_MESSAGES.generationNotFailed, "RECIPE_GENERATION_NOT_FAILED")
    schedule(userId, updated)
    return toGenerationDto(updated)
}

/** "Descartar" um pedido que falhou (não é receita: nada mais é apagado). */
export async function discardRecipeGeneration(userId: string, id: string): Promise<void> {
    const _id = toObjectId(id)
    if (!_id) throw generationNotFound()
    await dbConnect()
    const generation = await RecipeGeneration.findOne({ _id, userId: oid(userId) }).lean<IRecipeGeneration>()
    if (!generation) throw generationNotFound()
    if (generation.status !== "erro") throw conflict(RECIPE_MESSAGES.generationNotFailed, "RECIPE_GENERATION_NOT_FAILED")
    const removed = await RecipeGeneration.deleteOne({ _id, userId: oid(userId), status: "erro" })
    if (!removed.deletedCount) throw conflict(RECIPE_MESSAGES.generationNotFailed, "RECIPE_GENERATION_NOT_FAILED")
}

/** Apaga a geração desta tentativa (dentro da transação); outra tentativa ou descarte no meio: nada é gravado. */
async function consumeAttempt(current: Record<string, unknown>, session: ClientSession) {
    const removed = await RecipeGeneration.deleteOne(current, { session })
    if (!removed.deletedCount) throw new SupersededAttempt()
}

const versionOf = (numero: number, origem: IRecipeVersion["origem"], conteudo: RecipeContent, extra: Partial<IRecipeVersion> = {}): IRecipeVersion => ({ numero, criadaEm: new Date(), origem, pedidoAjuste: null, restauradaDe: null, oQueMudou: null, conteudo, ...extra })

/**
 * Execução em segundo plano. Só grava se a geração ainda estiver em `processando` NESTA tentativa. Sucesso: a receita
 * (ou a versão nova) e a remoção do pedido na mesma transação. Falha, agente indisponível, versão mudada no meio ou
 * qualquer erro inesperado: o pedido vira `erro` com a mensagem da tela (o dono vê "Tentar novamente").
 */
export async function processRecipeGeneration(userId: string, id: string, tentativa: string): Promise<void> {
    const log = loggerFor({ userId })
    await dbConnect()
    const current = { _id: oid(id), userId: oid(userId), status: "processando" as const, tentativa }
    const generation = await RecipeGeneration.findOne(current).lean<IRecipeGeneration>()
    if (!generation) return

    const fail = async (erro: string) => {
        const updated = await RecipeGeneration.updateOne(current, { $set: { status: "erro", erro, tentativa: null, processandoDesde: null } })
        if (updated.modifiedCount) await notifyGeneration(userId, { id, status: "erro", receitaId: generation.receitaId ? String(generation.receitaId) : null })
    }

    try {
        let recipe: IRecipe | null = null
        if (generation.tipo === "ajustar") {
            recipe = generation.receitaId ? await Recipe.findOne({ _id: generation.receitaId, userId: oid(userId) }).lean<IRecipe>() : null
            if (!recipe) {
                // A receita foi excluída no meio: o pedido de ajuste não tem mais a que se aplicar.
                await RecipeGeneration.deleteOne(current)
                await notifyGeneration(userId, { id, status: "erro", receitaId: generation.receitaId ? String(generation.receitaId) : null })
                return
            }
        }
        const { settings } = await loadChefAgentSettings()
        const availability = await chefAgentAvailability(settings)
        if (!availability.available) {
            log.warn({ generationId: id }, "[receitas] Agente Chef indisponível na execução")
            return await fail(RECIPE_MESSAGES.agentUnavailable)
        }
        const items = await PantryItem.find({ userId: oid(userId) }).lean<IPantryItem[]>()
        const today = todayIso()
        const pedido = toRequest(generation.pedido)
        const result: ChefRunResult = await runChef({
            userId,
            generationId: id,
            settings,
            tipo: generation.tipo,
            pedido,
            despensa: buildChefPantry(items),
            today,
            ajuste: recipe ? { receita: recipe.atual as RecipeContent, texto: generation.ajuste ?? "" } : null,
        })
        if (result.kind === "erro") {
            log.warn({ generationId: id, motivo: result.motivo, tentativas: result.tentativas }, "[receitas] O chef não montou uma receita válida")
            return await fail(RECIPE_MESSAGES.generationFailed)
        }
        // O admin pode ter desligado o chef (ou trocado para um provedor inválido) enquanto o modelo respondia: a resposta
        // dessa execução é descartada.
        const after = await chefAgentAvailability((await loadChefAgentSettings()).settings)
        if (!after.available) {
            log.warn({ generationId: id }, "[receitas] Agente Chef ficou indisponível durante a geração; resultado descartado")
            return await fail(RECIPE_MESSAGES.agentUnavailable)
        }

        const { receita, oQueMudou } = result
        if (generation.tipo === "criar") {
            const recipeId = new Types.ObjectId()
            await withTransaction(async (session) => {
                await consumeAttempt(current, session)
                await Recipe.insertMany(
                    [
                        {
                            _id: recipeId,
                            userId: oid(userId),
                            titulo: receita.titulo,
                            tituloNormalizado: normalizeName(receita.titulo),
                            restricoes: pedido.restricoes,
                            restricoesChaves: pedido.restricoes.map((option) => option.chave),
                            pedido,
                            versaoAtual: 1,
                            atual: receita,
                            versoes: [versionOf(1, "gerada", receita)],
                            nota: null,
                            cozinhadaVezes: 0,
                            ultimaVezCozinhada: null,
                        },
                    ],
                    { session },
                )
            })
            await recordAudit({ userId, entidade: RECIPE_AUDIT_ENTITY, entidadeId: String(recipeId), acao: "GERAR_RECEITA", depois: { versao: 1, porcoes: receita.porcoes, slider: pedido.slider, restricoes: pedido.restricoes.map((option) => option.chave), ingredientes: receita.ingredientes.length, tentativas: result.tentativas } })
            await notifyGeneration(userId, { id, status: "pronta", receitaId: String(recipeId) })
            return
        }

        const base = generation.versaoBase ?? recipe!.versaoAtual
        const numero = base + 1
        await withTransaction(async (session) => {
            await consumeAttempt(current, session)
            const updated = await Recipe.updateOne(
                { _id: recipe!._id, userId: oid(userId), versaoAtual: base },
                { $set: { atual: receita, titulo: receita.titulo, tituloNormalizado: normalizeName(receita.titulo), versaoAtual: numero }, $push: { versoes: versionOf(numero, "ajuste", receita, { pedidoAjuste: generation.ajuste, oQueMudou }) } },
                { session },
            )
            if (!updated.matchedCount) throw new RecipeVersionConflict()
        })
        await recordAudit({ userId, entidade: RECIPE_AUDIT_ENTITY, entidadeId: String(recipe!._id), acao: "AJUSTAR_RECEITA", antes: { versao: base }, depois: { versao: numero, porcoes: receita.porcoes, ingredientes: receita.ingredientes.length, tentativas: result.tentativas } })
        await notifyGeneration(userId, { id, status: "pronta", receitaId: String(recipe!._id) })
    } catch (error) {
        if (error instanceof SupersededAttempt) return
        if (error instanceof RecipeVersionConflict) {
            if (generation.receitaId && !(await Recipe.findOne({ _id: generation.receitaId, userId: oid(userId) }).lean<IRecipe>())) {
                // A receita foi excluída durante o ajuste: o pedido não tem mais a que se aplicar.
                await RecipeGeneration.deleteOne(current)
                return
            }
            log.warn({ generationId: id }, "[receitas] A receita mudou de versão durante o ajuste; nada foi gravado")
            return await fail(RECIPE_MESSAGES.recipeChanged)
        }
        log.error({ err: error instanceof Error ? error.message : String(error), generationId: id }, "[receitas] Falha inesperada na geração")
        await fail(RECIPE_MESSAGES.generationFailed)
    }
}
