import { normalizeName } from "@/features/despensa/normalize"
import type { RECIPE_BASICS } from "./constants"

/**
 * Os cinco básicos (módulo PURO): reconhecidos pelo nome do ingrediente, sem acento nem caixa, com hífens como espaço.
 * Só a forma do básico (e as variações comuns de preparo) conta: "açúcar mascavo" ou "azeite" não são básicos.
 */

type Basic = (typeof RECIPE_BASICS)[number]

const BASIC_FORMS: readonly [Basic, RegExp][] = [
    ["água", /^agua( (quente|fria|morna|fervente|filtrada|gelada|potavel|em temperatura ambiente))?$/],
    ["sal", /^sal( (refinado|fino|grosso|a gosto))?$/],
    ["óleo", /^oleo( (de soja|vegetal|de girassol|de milho|de canola))?$/],
    ["açúcar", /^acucar( (refinado|cristal))?$/],
    ["pimenta-do-reino", /^pimenta do reino( (moida|em po|preta|a gosto))?$/],
]

/** Forma comparável do nome: sem acento, minúsculas e hífens como espaço. */
export const comparableName = (value: string) => normalizeName(value.replace(/[-‐–—]/g, " "))

/** O básico que o nome descreve, ou `null`. */
export function basicOf(nome: string): Basic | null {
    const name = comparableName(nome)
    return BASIC_FORMS.find(([, form]) => form.test(name))?.[0] ?? null
}
