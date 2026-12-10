import { EMPTY_NUTRITION, agentAnswerSchema, reviewItemSchema, type AgentItem, type Nutrition, type ReviewItem } from "../schemas"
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

/** Itens da conferência a partir do texto do agente. `embalagens` = ids das fotos de embalagem do envio. */
export function readAgentAnswer(text: string, embalagens: readonly string[], newKey: () => string): ReviewItem[] {
    const parsed = agentAnswerSchema.safeParse(parseJsonAnswer(text))
    if (!parsed.success) throw new InvalidAgentAnswerError()
    const known = new Set(embalagens)
    return parsed.data.itens.map((item) => {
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
        })
        if (!review.success) throw new InvalidAgentAnswerError()
        return review.data
    })
}
