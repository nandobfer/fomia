import { randomUUID } from "node:crypto"
import { modelChainOf, runModelChain, type AiAgentSettings } from "@nandobfer/integracoes/ia/agents"
import type { AiProviderId } from "@nandobfer/integracoes/ia"
import { streamAi, type AiStreamFile } from "@nandobfer/integracoes/ia/server"
import { getFileObject } from "@nandobfer/integracoes/storage-s3/server"
import { loggerFor } from "@/lib/logger"
import { measureOperation } from "@/lib/observability/operations"
import { InvalidAgentAnswerError, readAgentAnswer, readNotaAnswer } from "../agent/answer"
import { buildPantryInstructions, buildPantryPrompt, type PromptPantryItem } from "../agent/prompt"
import { PANTRY_AGENT_ID, type PantrySubmissionMode } from "../constants"
import type { ReviewItem } from "../schemas"
import type { DeparaLineDto } from "../types"

/**
 * Leitura de um envio pelo Agente de Despensa (SOMENTE servidor): fotos do Storage como arquivos da mensagem, corrente
 * de modelos (principal + reservas) e a resposta validada por Zod. Nunca lança: o desfecho vem no resultado.
 */

export interface ReaderPhoto {
    id: string
    key: string
    tipo: "nota" | "embalagem"
    mediaType: string
}

export interface ReaderInput {
    userId: string
    submissionId: string
    texto: string
    fotos: readonly ReaderPhoto[]
    despensa: readonly PromptPantryItem[]
    settings: AiAgentSettings
    /** Tipo do envio (as instruções de produto ou de nota); padrão `texto`. */
    modo?: PantrySubmissionMode
    /** Produto novo de um item da nota (depara): a linha como impressa. */
    descricaoNota?: string | null
}

/** `linhas`: só na leitura da nota (os itens da nota, com a linha impressa). */
export type ReaderResult = { kind: "itens"; itens: ReviewItem[]; linhas?: DeparaLineDto[] } | { kind: "vazio" } | { kind: "erro"; motivo: string }

/** Identificador do usuário final mandado ao provedor (opaco e estável): ponto único para toda chamada da despensa. */
export const pantryEndUser = (userId: string) => userId.trim().toLowerCase()

async function loadFile(photo: ReaderPhoto): Promise<AiStreamFile> {
    const stored = await getFileObject(photo.key)
    const data = new Uint8Array(await new Response(stored.body).arrayBuffer())
    return { data, mediaType: photo.mediaType, filename: `${photo.id}.${photo.mediaType.split("/")[1] ?? "jpg"}` }
}

interface Attempt {
    text: string
    error: string | null
}

export async function readPantrySubmission(input: ReaderInput): Promise<ReaderResult> {
    return measureOperation("pantry_read", () => executeReader(input), (result) => result.kind === "erro")
}

async function executeReader(input: ReaderInput): Promise<ReaderResult> {
    const log = loggerFor({ userId: input.userId })
    const { settings } = input
    if (!settings.provider || !settings.model) return { kind: "erro", motivo: "Agente de Despensa sem provedor ou modelo" }
    const provider = settings.provider as AiProviderId
    let files: AiStreamFile[]
    try {
        files = await Promise.all(input.fotos.map(loadFile))
    } catch (error) {
        log.error({ err: error instanceof Error ? error.message : String(error), submissionId: input.submissionId }, "[despensa] Falha ao ler as fotos do envio no Storage")
        return { kind: "erro", motivo: "Fotos indisponíveis no Storage" }
    }
    const modo = input.modo ?? "texto"
    const instructions = buildPantryInstructions(settings.instrucoes, modo)
    const prompt = buildPantryPrompt({ texto: input.texto, fotos: input.fotos, despensa: input.despensa, descricaoNota: input.descricaoNota ?? null })
    const chain = modelChainOf({ model: settings.model, variant: settings.variant }, settings.fallbacks)
    try {
        const run = await runModelChain<(typeof chain)[number], Attempt>(
            chain,
            async (choice) => {
                let text = ""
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
                    files,
                    endUser: pantryEndUser(input.userId),
                    title: "Minha despensa",
                    consumption: { origin: PANTRY_AGENT_ID, subject: input.submissionId },
                })) {
                    if (event.type === "delta") text += event.text
                    else if (event.type === "error") error = event.message
                }
                return { text, error }
            },
            {
                shouldFallback: (result) => Boolean(result.error),
                reason: (result) => result.error,
                onSwitch: (change) => log.warn({ submissionId: input.submissionId, from: change.from.model, to: change.to.model }, "[despensa] Modelo falhou; tentando a reserva"),
            },
        )
        if (run.result.error) {
            log.warn({ submissionId: input.submissionId, model: run.choice.model }, "[despensa] Nenhum modelo leu o envio")
            return { kind: "erro", motivo: "A IA não respondeu" }
        }
        if (modo === "nota") {
            const linhas = readNotaAnswer(run.result.text, () => randomUUID())
            return linhas.length ? { kind: "itens", itens: linhas.map((linha) => linha.item), linhas } : { kind: "vazio" }
        }
        const itens = readAgentAnswer(run.result.text, input.fotos.filter((foto) => foto.tipo === "embalagem").map((foto) => foto.id), () => randomUUID())
        return itens.length ? { kind: "itens", itens } : { kind: "vazio" }
    } catch (error) {
        if (error instanceof InvalidAgentAnswerError) {
            log.warn({ submissionId: input.submissionId }, "[despensa] Resposta da IA fora do formato do item")
            return { kind: "erro", motivo: "Resposta fora do formato" }
        }
        log.error({ err: error instanceof Error ? error.message : String(error), submissionId: input.submissionId }, "[despensa] Falha na leitura do envio")
        return { kind: "erro", motivo: "Falha na leitura" }
    }
}
