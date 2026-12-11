import { z } from "zod"
import { PANTRY_BARCODE_MAX_LENGTH, PANTRY_CONTENT_UNITS, PANTRY_PACKAGE_TYPES, PANTRY_PHOTO_KINDS, PANTRY_TEXT_MAX_LENGTH } from "./constants"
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

/** Validade impressa no rótulo (data ISO `AAAA-MM-DD`). */
export const validadeSchema = z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Informe a validade como AAAA-MM-DD")
    .refine((value) => !Number.isNaN(Date.parse(`${value}T00:00:00Z`)) && new Date(`${value}T00:00:00Z`).toISOString().startsWith(value), "Validade inválida")

const contentComplete = (item: { conteudoValor: number | null; conteudoUnidade: string | null }, ctx: z.RefinementCtx) => {
    if ((item.conteudoValor === null) !== (item.conteudoUnidade === null)) ctx.addIssue({ code: "custom", path: [item.conteudoValor === null ? "conteudoValor" : "conteudoUnidade"], message: CONTENT_INCOMPLETE_MESSAGE })
}

/**
 * Item da conferência (o que a pessoa salva). `quantidade` = número de embalagens, maior que zero; o conteúdo é o de
 * UMA embalagem, com valor e unidade juntos (ou os dois vazios).
 */
const reviewItemBase = z.object({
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
        /** Validade lida no rótulo (`AAAA-MM-DD`); envio antigo, sem o campo, vale `null`. */
        validade: validadeSchema.nullable().default(null),
    })
export const reviewItemSchema = reviewItemBase.superRefine(contentComplete)
export type ReviewItem = z.infer<typeof reviewItemSchema>

/**
 * Proposta guardada no envio: como o item, mas o nome pode vir vazio (foto só com o código de barras de um produto novo):
 * a conferência destaca "Informe o nome" e o salvar continua exigindo o nome.
 */
export const reviewProposalSchema = reviewItemBase.extend({ nome: z.string().trim().max(120) }).superRefine(contentComplete)

/** Envio que a tela mostrou: salvar e cancelar só valem sobre ele e sobre essa revisão. */
export const submissionRefSchema = z.object({ id: z.string().min(1).max(64), revisao: z.number().int().nonnegative() })
export type SubmissionRef = z.infer<typeof submissionRefSchema>

/** Código de barras: normalizado por `normalizeBarcode` (só dígitos e letras), até 40 caracteres; vazio é recusado. */
export const barcodeSchema = z
    .string()
    .max(200)
    .transform((value, ctx) => {
        const codigo = normalizeBarcode(value)
        if (codigo && codigo.length <= PANTRY_BARCODE_MAX_LENGTH) return codigo
        ctx.addIssue({ code: "custom", message: "Código inválido" })
        return z.NEVER
    })

/** Salvar a conferência. */
export const saveReviewSchema = submissionRefSchema.extend({ itens: z.array(reviewItemSchema).min(1).max(500) })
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

/** Capa do item salvo (`PUT /despensa/itens/{id}/capa`). */
export const setCoverSchema = z.object({ fotoId: z.string().min(1).max(64) })

/** Campos extras do upload de foto do envio: os códigos lidos no aparelho e o item da nota do produto novo (depara). */
export interface PhotoUploadExtras {
    codigos: string[]
    itemNota: string | null
}

/** Pedido de leitura do produto novo de um item da nota (depara). */
export const deparaReadSchema = submissionRefSchema.extend({ chave: z.string().min(1).max(64) })
export type DeparaReadInput = z.infer<typeof deparaReadSchema>

/** Decisão de um item da nota ao concluir o depara. */
export const deparaDestinationSchema = z.discriminatedUnion("tipo", [
    // `leituraId`: o vínculo veio da leitura das fotos do produto (código já cadastrado), identificada pelo id: o servidor
    // aplica o rótulo lido e guarda as fotos, como faria no produto novo, só se essa leitura ainda for a atual.
    z.object({ tipo: z.literal("existente"), id: z.string().min(1).max(64), quantidade: z.number().finite().positive("Informe uma quantidade maior que zero"), leituraId: z.string().min(1).max(64).optional() }),
    // `leituraId`: a leitura de que o produto conferido saiu; só vale se ainda for a leitura atual do item.
    z.object({ tipo: z.literal("novo"), item: reviewItemSchema, leituraId: z.string().min(1).max(64) }),
    z.object({ tipo: z.literal("ignorar") }),
])
export type DeparaDestination = z.infer<typeof deparaDestinationSchema>

export const concludeDeparaSchema = submissionRefSchema.extend({
    linhas: z.array(z.object({ chave: z.string().min(1).max(64), destino: deparaDestinationSchema })).min(1).max(500),
})
export type ConcludeDeparaInput = z.infer<typeof concludeDeparaSchema>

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
    /** Código de barras exato: no máximo um item, pelo índice único. */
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
    validade: looseText,
    /** Linha da nota (só na leitura da nota): a descrição como impressa, o código, a quantidade, a unidade e o valor. */
    descricaoNota: looseText,
    codigoNota: looseText,
    quantidadeNota: looseNumber,
    unidadeNota: looseText,
    valorTotal: looseNumber,
})
export const agentAnswerSchema = z.object({ itens: z.array(agentItemSchema).max(500) })
export type AgentItem = z.infer<typeof agentItemSchema>
