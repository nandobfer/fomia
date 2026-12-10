import { z } from "zod"
import { PANTRY_BARCODE_MAX_LENGTH, PANTRY_CONTENT_UNITS, PANTRY_PACKAGE_TYPES, PANTRY_PHOTO_KINDS, PANTRY_SCAN_PHOTO_ROLES, PANTRY_TEXT_MAX_LENGTH } from "./constants"
import { normalizeBarcode } from "./normalize"

/**
 * Formatos da Minha despensa (módulo PURO). O item da conferência é a fonte de todos os tipos; a resposta do agente é
 * lida com um schema tolerante a `null`/ausentes e convertida para ele.
 */

const optionalNumber = z.number().finite().nonnegative().nullable()

export const NUTRITION_FIELDS = [
    { key: "valorEnergeticoKcal", label: "Valor energético", unidade: "kcal" },
    { key: "carboidratosG", label: "Carboidratos", unidade: "g" },
    { key: "acucaresTotaisG", label: "Açúcares totais", unidade: "g" },
    { key: "acucaresAdicionadosG", label: "Açúcares adicionados", unidade: "g" },
    { key: "proteinasG", label: "Proteínas", unidade: "g" },
    { key: "gordurasTotaisG", label: "Gorduras totais", unidade: "g" },
    { key: "gordurasSaturadasG", label: "Gorduras saturadas", unidade: "g" },
    { key: "gordurasTransG", label: "Gorduras trans", unidade: "g" },
    { key: "fibraAlimentarG", label: "Fibra alimentar", unidade: "g" },
    { key: "sodioMg", label: "Sódio", unidade: "mg" },
] as const
export type NutritionKey = (typeof NUTRITION_FIELDS)[number]["key"]

export const nutritionSchema = z.object({
    porcaoValor: optionalNumber,
    porcaoUnidade: z.string().trim().max(20).nullable(),
    valorEnergeticoKcal: optionalNumber,
    carboidratosG: optionalNumber,
    acucaresTotaisG: optionalNumber,
    acucaresAdicionadosG: optionalNumber,
    proteinasG: optionalNumber,
    gordurasTotaisG: optionalNumber,
    gordurasSaturadasG: optionalNumber,
    gordurasTransG: optionalNumber,
    fibraAlimentarG: optionalNumber,
    sodioMg: optionalNumber,
})
export type Nutrition = z.infer<typeof nutritionSchema>

export const EMPTY_NUTRITION: Nutrition = {
    porcaoValor: null,
    porcaoUnidade: null,
    valorEnergeticoKcal: null,
    carboidratosG: null,
    acucaresTotaisG: null,
    acucaresAdicionadosG: null,
    proteinasG: null,
    gordurasTotaisG: null,
    gordurasSaturadasG: null,
    gordurasTransG: null,
    fibraAlimentarG: null,
    sodioMg: null,
}

export const nutritionExtraSchema = z.object({
    nome: z.string().trim().min(1).max(80),
    valor: z.number().finite().nonnegative(),
    unidade: z.string().trim().max(20),
})
export type NutritionExtra = z.infer<typeof nutritionExtraSchema>

export const pantryPackageTypeSchema = z.enum(PANTRY_PACKAGE_TYPES)
export const pantryContentUnitSchema = z.enum(PANTRY_CONTENT_UNITS)

export const CONTENT_INCOMPLETE_MESSAGE = "Informe o valor e a unidade do conteúdo"
const nullableText = (max: number) =>
    z
        .string()
        .trim()
        .max(max)
        .nullable()
        .transform((value) => (value ? value : null))

/**
 * Item da conferência (o que a pessoa salva). `quantidade` = número de embalagens, maior que zero; o conteúdo é o de
 * UMA embalagem, com valor e unidade juntos (ou os dois vazios).
 */
export const reviewItemSchema = z
    .object({
        chave: z.string().min(1).max(64),
        nome: z.string().trim().min(1, "Informe o nome").max(120),
        quantidade: z.number().finite().positive("Informe uma quantidade maior que zero"),
        embalagem: pantryPackageTypeSchema,
        conteudoValor: z.number().finite().positive("O conteúdo precisa ser maior que zero").nullable(),
        conteudoUnidade: pantryContentUnitSchema.nullable(),
        categorias: z.array(z.string().trim().min(1).max(40)).max(20),
        marca: nullableText(80),
        codigoBarras: nullableText(40),
        nutricional: nutritionSchema,
        nutricionalExtra: z.array(nutritionExtraSchema).max(40),
        /** Ids das fotos de embalagem do envio (a primeira é a capa). Sem teto: o envio não limita a quantidade de fotos. */
        fotos: z.array(z.string().min(1).max(64)),
        foraDaNota: z.boolean(),
    })
    .superRefine((item, ctx) => {
        if ((item.conteudoValor === null) !== (item.conteudoUnidade === null)) ctx.addIssue({ code: "custom", path: [item.conteudoValor === null ? "conteudoValor" : "conteudoUnidade"], message: CONTENT_INCOMPLETE_MESSAGE })
    })
export type ReviewItem = z.infer<typeof reviewItemSchema>

/** Envio que a tela mostrou: salvar e cancelar só valem sobre ele e sobre essa revisão. */
export const submissionRefSchema = z.object({ id: z.string().min(1).max(64), revisao: z.number().int().nonnegative() })
export type SubmissionRef = z.infer<typeof submissionRefSchema>

/**
 * Código de barras vindo do escaneador (lido ou digitado): normalizado por `normalizeBarcode` (só dígitos e letras),
 * até 40 caracteres. Vazio depois da normalização é recusado.
 */
export const barcodeSchema = z
    .string()
    .max(200)
    .transform((value, ctx) => {
        const codigo = normalizeBarcode(value)
        if (codigo && codigo.length <= PANTRY_BARCODE_MAX_LENGTH) return codigo
        ctx.addIssue({ code: "custom", message: "Código inválido" })
        return z.NEVER
    })

/**
 * Salvar a conferência. `escaneado`: chave do item que é o produto escaneado (só vale quando o envio tem código
 * escaneado; a marcação implícita só vale para proposta única vinculada às fotos de um envio exclusivamente escaneado).
 */
export const saveReviewSchema = submissionRefSchema.extend({ itens: z.array(reviewItemSchema).min(1).max(500), escaneado: z.string().min(1).max(64).nullable().default(null) })
export type SaveReviewInput = z.infer<typeof saveReviewSchema>

/** Ajuste da quantidade de embalagens de um item salvo: aceita zero (em falta), nunca negativo. */
export const adjustQuantitySchema = z.object({
    quantidadeEmbalagens: z.number().finite().nonnegative("A quantidade não pode ser negativa").optional(),
    /**
     * Campo do contrato antigo (antes da FOM-3 era peso/volume ou contagem): uma aba aberta antes do deploy ainda o manda.
     * É aceito no formato só para ser recusado com a instrução de recarregar (`adjustPantryQuantity`), nunca gravado.
     */
    quantidade: z.unknown().optional(),
})
export type AdjustQuantityInput = z.infer<typeof adjustQuantitySchema>

/** Somar embalagens a um item salvo (escaneador): mais que zero, com o código escaneado (vai para a auditoria). */
export const addPackagesSchema = z.object({
    embalagens: z.number().finite().positive("Informe uma quantidade maior que zero"),
    codigo: barcodeSchema,
})
export type AddPackagesInput = z.infer<typeof addPackagesSchema>

/** Campos opcionais do upload de foto do produto escaneado (os dois juntos). */
export const scanPhotoFieldsSchema = z.object({ codigoEscaneado: barcodeSchema, papel: z.enum(PANTRY_SCAN_PHOTO_ROLES) })
export type ScanPhotoFields = z.infer<typeof scanPhotoFieldsSchema>

/** Pedido de leitura: o texto e o envio que a tela mostrava (`id`/`revisao` nulos = tela sem envio). */
export const readSubmissionSchema = z.object({
    texto: z.string().max(PANTRY_TEXT_MAX_LENGTH).default(""),
    id: z.string().min(1).max(64).nullable().default(null),
    revisao: z.number().int().nonnegative().nullable().default(null),
})

export const pantryPhotoKindSchema = z.enum(PANTRY_PHOTO_KINDS)

export const listFiltersSchema = z.object({
    busca: z.string().trim().max(120).default(""),
    categorias: z.array(z.string().trim().min(1).max(40)).max(20).default([]),
    /** Código de barras exato (escaneador): no máximo um item, pelo índice único. */
    codigo: z.string().max(200).optional(),
})
export type PantryListFilters = z.infer<typeof listFiltersSchema>

/* Resposta do agente: tolerante a campos ausentes/nulos; vira `ReviewItem` em `agentItemToReview`. */
const looseNumber = z.number().finite().nonnegative().nullish()
const looseText = z.string().nullish()

export const agentItemSchema = z.object({
    nome: z.string().trim().min(1).max(120),
    /** Número de embalagens. */
    quantidade: z.number().finite().positive(),
    embalagem: pantryPackageTypeSchema,
    /** Conteúdo de UMA embalagem; só metade preenchida vira os dois `null` na leitura. */
    conteudoValor: z.number().finite().positive().nullish(),
    conteudoUnidade: pantryContentUnitSchema.nullish(),
    categorias: z.array(z.string().trim().min(1).max(40)).nullish(),
    marca: looseText,
    codigoBarras: looseText,
    nutricional: z
        .object({
            porcaoValor: looseNumber,
            porcaoUnidade: looseText,
            valorEnergeticoKcal: looseNumber,
            carboidratosG: looseNumber,
            acucaresTotaisG: looseNumber,
            acucaresAdicionadosG: looseNumber,
            proteinasG: looseNumber,
            gordurasTotaisG: looseNumber,
            gordurasSaturadasG: looseNumber,
            gordurasTransG: looseNumber,
            fibraAlimentarG: looseNumber,
            sodioMg: looseNumber,
        })
        .nullish(),
    nutricionalExtra: z.array(nutritionExtraSchema).nullish(),
    fotos: z.array(z.string()).nullish(),
    foraDaNota: z.boolean().nullish(),
})
export const agentAnswerSchema = z.object({ itens: z.array(agentItemSchema).max(500) })
export type AgentItem = z.infer<typeof agentItemSchema>
