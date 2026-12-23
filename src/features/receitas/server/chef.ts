import { modelChainOf, runModelChain } from "@nandobfer/integracoes/ia/agents"
import type { AiProviderId } from "@nandobfer/integracoes/ia"
import { streamAi } from "@nandobfer/integracoes/ia/server"
import { InvalidAgentAnswerError, parseJsonAnswer } from "@/features/despensa/agent/answer"
import { loggerFor } from "@/lib/logger"
import { measureOperation } from "@/lib/observability/operations"
import { buildChefInstructions, buildChefPrompt } from "../agent/prompt"
import { RECIPE_AGENT_ID, RECIPE_CORRECTIONS_MAX, RECIPE_GENERATION_DEADLINE_MS } from "../constants"
import type { ChefAgentSettings } from "../schemas"
import type { RecipeContent, RecipeRequest } from "../types"
import { validateChefAnswer, type ChefPantryEntry } from "../validation"

/**
 * Execução do Agente Chef (SOMENTE servidor): corrente de modelos (principal + reservas), resposta validada
 * (`validateChefAnswer`) e, quando recusada, até 2 pedidos de correção com os motivos. Nunca lança: o desfecho vem no
 * resultado. Os logs levam só ids, contagens e o motivo — nunca o pedido, a resposta nem os problemas.
 */

export interface ChefRunInput {
    userId: string
    generationId: string
    settings: ChefAgentSettings
    tipo: "criar" | "ajustar"
    pedido: RecipeRequest
    despensa: readonly ChefPantryEntry[]
    today: string
    ajuste?: { receita: RecipeContent; texto: string } | null
    /** Teto técnico da geração (todas as tentativas); o padrão é `RECIPE_GENERATION_DEADLINE_MS`. */
    signal?: AbortSignal
}

export type ChefRunResult = { kind: "receita"; receita: RecipeContent; oQueMudou: string | null; tentativas: number } | { kind: "erro"; motivo: string; tentativas: number }

/** Identificador do usuário final mandado ao provedor (opaco e estável). */
export const recipeEndUser = (userId: string) => userId.trim().toLowerCase()

interface Attempt {
    text: string
    error: string | null
}

export async function runChef(input: ChefRunInput): Promise<ChefRunResult> {
    return measureOperation(input.tipo === "ajustar" ? "recipe_adjust" : "recipe_create", () => executeChef(input), (result) => result.kind === "erro")
}

async function executeChef(input: ChefRunInput): Promise<ChefRunResult> {
    const log = loggerFor({ userId: input.userId })
    const { settings } = input
    if (!settings.provider || !settings.model) return { kind: "erro", motivo: "Agente Chef sem provedor ou modelo", tentativas: 0 }
    const provider = settings.provider as AiProviderId
    const signal = input.signal ?? AbortSignal.timeout(RECIPE_GENERATION_DEADLINE_MS)
    const instructions = buildChefInstructions(settings.instrucoes)
    const chain = modelChainOf({ model: settings.model, variant: settings.variant }, settings.fallbacks)
    let correcao: { problemas: string[]; respostaAnterior: string } | null = null

    for (let tentativa = 1; tentativa <= RECIPE_CORRECTIONS_MAX + 1; tentativa++) {
        const prompt = buildChefPrompt({ tipo: input.tipo, pedido: input.pedido, despensa: input.despensa, today: input.today, ajuste: input.ajuste ?? null, correcao })
        let text: string
        try {
            const run = await runModelChain<(typeof chain)[number], Attempt>(
                chain,
                async (choice) => {
                    let out = ""
                    let error: string | null = null
                    for await (const event of streamAi({
                        provider,
                        model: choice.model ?? settings.model!,
                        variant: choice.variant ?? null,
                        agent: settings.agent,
                        temperature: settings.temperature,
                        maxOutputTokens: settings.maxOutputTokens,
                        instructions,
                        prompt,
                        signal,
                        endUser: recipeEndUser(input.userId),
                        title: "Receitas",
                        consumption: { origin: RECIPE_AGENT_ID, subject: input.generationId },
                    })) {
                        if (event.type === "delta") out += event.text
                        else if (event.type === "error") error = event.message
                    }
                    return { text: out, error }
                },
                {
                    signal,
                    shouldFallback: (result) => Boolean(result.error),
                    reason: (result) => result.error,
                    onSwitch: (change) => log.warn({ generationId: input.generationId, from: change.from.model, to: change.to.model }, "[receitas] Modelo falhou; tentando a reserva"),
                },
            )
            if (run.result.error) {
                log.warn({ generationId: input.generationId, model: run.choice.model, tentativa }, "[receitas] Nenhum modelo respondeu ao chef")
                return { kind: "erro", motivo: "A IA não respondeu", tentativas: tentativa }
            }
            text = run.result.text
        } catch (error) {
            log.error({ err: error instanceof Error ? error.message : String(error), generationId: input.generationId, tentativa }, "[receitas] Falha na geração")
            return { kind: "erro", motivo: signal.aborted ? "Tempo esgotado" : "Falha na geração", tentativas: tentativa }
        }

        let raw: unknown
        try {
            raw = parseJsonAnswer(text)
        } catch (error) {
            if (!(error instanceof InvalidAgentAnswerError)) throw error
            raw = undefined
        }
        const result = validateChefAnswer(raw, { tipo: input.tipo, porcoes: input.pedido.porcoes, slider: input.pedido.slider, despensa: input.despensa, today: input.today })
        if (result.ok) return { kind: "receita", receita: result.receita, oQueMudou: result.oQueMudou, tentativas: tentativa }
        log.warn({ generationId: input.generationId, tentativa, problemas: result.problemas.length, tamanhoResposta: text.length }, "[receitas] Resposta do chef recusada pela validação")
        correcao = { problemas: result.problemas, respostaAnterior: text }
    }
    return { kind: "erro", motivo: "Resposta inconsistente depois das correções", tentativas: RECIPE_CORRECTIONS_MAX + 1 }
}
