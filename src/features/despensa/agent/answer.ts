import type { DeparaLineDto } from "../types"
import { EMPTY_NUTRITION, agentAnswerSchema, reviewItemSchema, validadeSchema, type AgentItem, type Nutrition, type ReviewItem } from "../schemas"
import { normalizeBarcode, uniqueCategories } from "../normalize"
import { roundQuantity } from "../units"

/**
 * Leitura da resposta do Agente de Despensa (módulo PURO): JSON (com ou sem cercas de código) → `{ itens }` validado
 * por Zod → itens da conferência. Qualquer desvio do formato é `InvalidAgentAnswerError` (falha de leitura).
 */
export class InvalidAgentAnswerError extends Error {
    constructor(message = "A resposta da IA está fora do formato do item") {
        super(message)
        this.name = "InvalidAgentAnswerError"
    }
}

function outerObject(body: string): unknown {
    const start = body.indexOf("{")
    const end = body.lastIndexOf("}")
    if (start < 0 || end <= start) return undefined
    try {
        return JSON.parse(body.slice(start, end + 1))
    } catch {
        return undefined
    }
}

/** Objeto JSON da resposta: o mais externo do texto ou o conteúdo da primeira cerca de código. */
export function parseJsonAnswer(text: string): unknown {
    const whole = outerObject(text)
    if (whole !== undefined) return whole
    const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(text)
    const inFence = fenced?.[1] ? outerObject(fenced[1]) : undefined
    if (inFence !== undefined) return inFence
    throw new InvalidAgentAnswerError()
}

function toNutrition(raw: AgentItem["nutricional"]): Nutrition {
    const out: Nutrition = { ...EMPTY_NUTRITION }
    if (!raw) return out
    for (const key of Object.keys(out) as (keyof Nutrition)[]) {
        const value = raw[key]
        if (value === undefined || value === null || value === "") continue
        ;(out as Record<string, unknown>)[key] = value
    }
    return out
}

/** Validade só no formato `AAAA-MM-DD` e válida; o resto vira `null` (a pessoa completa, nada é inventado). */
const toValidade = (value: string | null | undefined) => {
    const parsed = validadeSchema.safeParse(value?.trim())
    return parsed.success ? parsed.data : null
}

const parseAnswer = (text: string) => {
    const parsed = agentAnswerSchema.safeParse(parseJsonAnswer(text))
    if (!parsed.success) throw new InvalidAgentAnswerError()
    return parsed.data.itens
}

/** Itens da conferência a partir do texto do agente. `embalagens` = ids das fotos de embalagem do envio. */
export function readAgentAnswer(text: string, embalagens: readonly string[], newKey: () => string): ReviewItem[] {
    return parseAnswer(text).map((item) => toReviewItem(item, new Set(embalagens), newKey))
}

/**
 * Itens da nota (depara) a partir do texto do agente: a linha como impressa e o item convertido. Sem descrição impressa,
 * vale o nome; números fora do formato viram `null`.
 */
export function readNotaAnswer(text: string, newKey: () => string): DeparaLineDto[] {
    return parseAnswer(text).map((raw) => {
        const item = { ...toReviewItem(raw, new Set(), newKey), fotos: [], foraDaNota: false }
        const numero = (value: number | null | undefined) => (typeof value === "number" && Number.isFinite(value) ? value : null)
        return {
            chave: item.chave,
            descricao: (raw.descricaoNota?.trim() || item.nome).slice(0, 200),
            codigo: normalizeBarcode(raw.codigoNota)?.slice(0, 40) ?? null,
            quantidadeNota: numero(raw.quantidadeNota),
            unidadeNota: raw.unidadeNota?.trim().slice(0, 10) || null,
            valor: numero(raw.valorTotal),
            item,
        }
    })
}

function toReviewItem(item: AgentItem, known: ReadonlySet<string>, newKey: () => string): ReviewItem {
    // Conteúdo só com valor E unidade; metade preenchida vira os dois vazios (a pessoa completa na conferência).
    const valor = item.conteudoValor ?? null
    const unidade = item.conteudoUnidade ?? null
    const complete = valor !== null && unidade !== null
    const review = reviewItemSchema.safeParse({
        chave: newKey(),
        nome: item.nome,
        quantidade: roundQuantity(item.quantidade),
        embalagem: item.embalagem,
        conteudoValor: complete ? roundQuantity(valor) : null,
        conteudoUnidade: complete ? unidade : null,
        categorias: uniqueCategories(item.categorias ?? []),
        marca: item.marca?.trim() || null,
        codigoBarras: normalizeBarcode(item.codigoBarras),
        nutricional: toNutrition(item.nutricional),
        nutricionalExtra: item.nutricionalExtra ?? [],
        // Só fotos de embalagem deste envio, sem repetir.
        fotos: [...new Set((item.fotos ?? []).filter((id) => known.has(id)))],
        foraDaNota: item.foraDaNota ?? false,
        validade: toValidade(item.validade),
    })
    if (!review.success) throw new InvalidAgentAnswerError()
    return review.data
}
