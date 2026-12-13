import { z } from "zod"
import { aiAgentSettingsSchema } from "@nandobfer/integracoes/ia/agents"
import { normalizeName } from "@/features/despensa/normalize"
import {
    INGREDIENT_ORIGINS,
    PANTRY_USAGE_DEFAULT,
    RECIPE_ADJUST_MAX_LENGTH,
    RECIPE_RATING_FILTERS,
    RECIPE_RESTRICTIONS_MAX,
    RECIPE_SERVINGS_DEFAULT,
    RECIPE_SERVINGS_MAX,
    RECIPE_SERVINGS_MIN,
    RECIPE_SORTS,
    RECIPE_TEXT_MAX_LENGTH,
    RESTRICTION_LABEL_MAX,
} from "./constants"

/** Schemas das Receitas (módulo PURO). */

export const RESTRICTION_KEY_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/

export const restrictionOptionSchema = z
    .object({
        chave: z.string().max(60).regex(RESTRICTION_KEY_PATTERN, "Chave de restrição inválida"),
        rotulo: z.string().trim().min(1, "Informe o nome da restrição").max(RESTRICTION_LABEL_MAX, `Use até ${RESTRICTION_LABEL_MAX} caracteres`),
    })
    .strict()

/** Lista de restrições da aba: no máximo 30, sem nome nem chave repetidos (nomes comparados sem acento nem caixa). */
export const restrictionListSchema = z
    .array(restrictionOptionSchema)
    .max(RECIPE_RESTRICTIONS_MAX, `Use até ${RECIPE_RESTRICTIONS_MAX} restrições`)
    .superRefine((list, ctx) => {
        const labels = new Set<string>()
        const keys = new Set<string>()
        list.forEach((option, index) => {
            const label = normalizeName(option.rotulo)
            if (labels.has(label)) ctx.addIssue({ code: "custom", path: [index, "rotulo"], message: `A restrição "${option.rotulo}" está repetida` })
            if (keys.has(option.chave)) ctx.addIssue({ code: "custom", path: [index, "chave"], message: `A chave "${option.chave}" está repetida` })
            labels.add(label)
            keys.add(option.chave)
        })
    })

/** Configuração do Agente Chef: a configuração padrão dos agentes de texto mais a lista de restrições. */
export const chefAgentSettingsSchema = aiAgentSettingsSchema.extend({ restricoes: restrictionListSchema })
export type ChefAgentSettings = z.infer<typeof chefAgentSettingsSchema>

/** Slug estável de uma restrição nova (o rótulo sem acento), sem colidir com as chaves já usadas. */
export function restrictionKeyOf(rotulo: string, taken: readonly string[]): string {
    const base =
        normalizeName(rotulo)
            .replace(/[^a-z0-9]+/g, "-")
            .replace(/^-+|-+$/g, "")
            .slice(0, 50) || "restricao"
    let key = base
    for (let n = 2; taken.includes(key); n++) key = `${base}-${n}`
    return key
}

export const pantryUsageSchema = z.number().int().min(1).max(5)

/** Pedido de receita. */
export const recipeRequestSchema = z
    .object({
        texto: z.string().max(RECIPE_TEXT_MAX_LENGTH, `Use até ${RECIPE_TEXT_MAX_LENGTH} caracteres`).default(""),
        restricoes: z.array(z.string().max(60)).max(RECIPE_RESTRICTIONS_MAX).default([]),
        porcoes: z.number().int().min(RECIPE_SERVINGS_MIN).max(RECIPE_SERVINGS_MAX).default(RECIPE_SERVINGS_DEFAULT),
        slider: pantryUsageSchema.default(PANTRY_USAGE_DEFAULT),
        priorizarVencimento: z.boolean().default(false),
    })
    .strict()
export type RecipeRequestInput = z.infer<typeof recipeRequestSchema>

export const adjustRequestSchema = z
    .object({
        texto: z.string().trim().min(1, "Diga ao chef o que ajustar").max(RECIPE_ADJUST_MAX_LENGTH, `Use até ${RECIPE_ADJUST_MAX_LENGTH} caracteres`),
        versaoAtual: z.number().int().min(1),
    })
    .strict()
export type AdjustRequestInput = z.infer<typeof adjustRequestSchema>

export const restoreVersionSchema = z.object({ versaoAtual: z.number().int().min(1) }).strict()

export const ratingSchema = z.object({ nota: z.number().int().min(1).max(5) }).strict()

export const cookSchema = z
    .object({
        /** Versão da receita que a conferência mostrou: outra versão responde 409 sem descontar nada. */
        versaoAtual: z.number().int().min(1),
        itens: z
            .array(z.object({ itemId: z.string().min(1).max(40), versao: z.number().int().min(0), desconto: z.number().finite().min(0, "O desconto não pode ser negativo") }).strict())
            .max(100),
    })
    .strict()
export type CookInput = z.infer<typeof cookSchema>

/** Filtros do livro (query string). */
export const recipeListFiltersSchema = z.object({
    busca: z.string().max(120).default(""),
    ordem: z.enum(RECIPE_SORTS).catch("recentes").default("recentes"),
    nota: z.enum(RECIPE_RATING_FILTERS).catch("qualquer").default("qualquer"),
    restricoes: z.array(z.string().max(60)).max(RECIPE_RESTRICTIONS_MAX).default([]),
    pagina: z.coerce.number().int().min(0).max(10_000).catch(0).default(0),
})
export type RecipeListFilters = z.infer<typeof recipeListFiltersSchema>

/** Resposta do chef (o que a IA devolve; os vínculos usam as referências curtas `D1…Dn`). */
const optionalNumber = z.preprocess((value) => (value === undefined ? null : value), z.number().finite().positive().nullable())
/** "a gosto" (sem acento nem caixa): a única medida que dispensa a quantidade. */
export const isToTaste = (medida: string) => normalizeName(medida) === "a gosto"

/**
 * Ingrediente da resposta: medida legível obrigatória e quantidade positiva — só `quantidade: null` com a medida "a
 * gosto" dispensa o número. Quantidade ausente ou medida vazia são recusadas (o chef corrige).
 */
export const chefIngredientSchema = z
    .object({
        id: z.string().trim().min(1).max(20),
        nome: z.string().trim().min(1).max(80),
        quantidade: z.number().finite().positive().nullable(),
        medida: z.string().trim().min(1).max(40),
        origem: z.enum(INGREDIENT_ORIGINS),
        ref: z.preprocess((value) => (value === undefined || value === "" ? null : value), z.string().trim().max(10).nullable()),
        consumoEmbalagens: optionalNumber,
    })
    .superRefine((ingredient, ctx) => {
        if (ingredient.quantidade === null && !isToTaste(ingredient.medida)) ctx.addIssue({ code: "custom", path: ["quantidade"], message: "Informe a quantidade (só \"a gosto\" dispensa o número)" })
    })
export const chefStepSchema = z.object({
    numero: z.number().int().min(1),
    texto: z.string().trim().min(1).max(1000),
    /** Opcional: os ingredientes do passo vêm das referências `{iN}` do texto; se vier, precisa bater com elas. */
    usa: z.array(z.string().trim().min(1).max(20)).max(60).default([]),
})
export const chefAnswerSchema = z.object({
    titulo: z.string().trim().min(1).max(120),
    descricao: z.string().trim().max(400).default(""),
    porcoes: z.number().int().min(RECIPE_SERVINGS_MIN).max(RECIPE_SERVINGS_MAX),
    tempoPreparoMin: z.number().int().min(1).max(1440),
    ingredientes: z.array(chefIngredientSchema).min(1).max(60),
    passos: z.array(chefStepSchema).min(1).max(40),
    oQueMudou: z.preprocess((value) => (value === undefined ? null : value), z.string().trim().max(600).nullable()),
})
export type ChefAnswer = z.infer<typeof chefAnswerSchema>
export type ChefIngredient = z.infer<typeof chefIngredientSchema>
