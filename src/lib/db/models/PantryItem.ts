import mongoose, { Schema, type Model, type Types } from "mongoose"

/**
 * Item da Minha despensa (`pantry_items`). Privado da dona (`userId`): toda leitura e escrita filtra por ele.
 * `nomeNormalizado` (sem acentos, minúsculas) serve à soma, à busca e à ordem alfabética. As fotos ficam no Storage
 * S3; aqui só as chaves.
 */
export interface IPantryPhoto {
    id: string
    key: string
    mediaType: string
}

export interface IPantryNutrition {
    porcaoValor: number | null
    porcaoUnidade: string | null
    valorEnergeticoKcal: number | null
    carboidratosG: number | null
    acucaresTotaisG: number | null
    acucaresAdicionadosG: number | null
    proteinasG: number | null
    gordurasTotaisG: number | null
    gordurasSaturadasG: number | null
    gordurasTransG: number | null
    fibraAlimentarG: number | null
    sodioMg: number | null
}

export interface IPantryItem {
    _id: Types.ObjectId
    userId: Types.ObjectId
    nome: string
    nomeNormalizado: string
    quantidade: number
    unidade: "unidade" | "g" | "kg" | "ml" | "l"
    categorias: string[]
    /** Categorias sem acento nem caixa (filtro: "Grãos" e "graos" são a mesma opção). */
    categoriasNormalizadas: string[]
    marca: string | null
    codigoBarras: string | null
    nutricional: IPantryNutrition
    nutricionalExtra: { nome: string; valor: number; unidade: string }[]
    fotos: IPantryPhoto[]
    /** Versão do item (sobe a cada gravação): a soma só grava sobre a versão que leu. */
    versao: number
    createdAt: Date
    updatedAt: Date
}

export const PantryPhotoSchema = new Schema<IPantryPhoto>({ id: { type: String, required: true }, key: { type: String, required: true }, mediaType: { type: String, required: true } }, { _id: false })

const num = { type: Number, default: null }
const NutritionSchema = new Schema<IPantryNutrition>(
    {
        porcaoValor: num,
        porcaoUnidade: { type: String, default: null },
        valorEnergeticoKcal: num,
        carboidratosG: num,
        acucaresTotaisG: num,
        acucaresAdicionadosG: num,
        proteinasG: num,
        gordurasTotaisG: num,
        gordurasSaturadasG: num,
        gordurasTransG: num,
        fibraAlimentarG: num,
        sodioMg: num,
    },
    { _id: false },
)

const PantryItemSchema = new Schema<IPantryItem>(
    {
        userId: { type: Schema.Types.ObjectId, required: true, index: true },
        nome: { type: String, required: true, trim: true },
        nomeNormalizado: { type: String, required: true },
        quantidade: { type: Number, required: true, min: 0 },
        unidade: { type: String, required: true, enum: ["unidade", "g", "kg", "ml", "l"] },
        categorias: { type: [String], default: [] },
        categoriasNormalizadas: { type: [String], default: [] },
        marca: { type: String, default: null },
        codigoBarras: { type: String, default: null },
        nutricional: { type: NutritionSchema, default: () => ({}) },
        nutricionalExtra: { type: [new Schema({ nome: String, valor: Number, unidade: String }, { _id: false })], default: [] },
        fotos: { type: [PantryPhotoSchema], default: [] },
        versao: { type: Number, default: 0 },
    },
    { collection: "pantry_items", timestamps: true },
)

PantryItemSchema.index({ userId: 1, nomeNormalizado: 1 })
PantryItemSchema.index({ userId: 1, codigoBarras: 1 })
PantryItemSchema.index({ userId: 1, categoriasNormalizadas: 1 })

export const PantryItem: Model<IPantryItem> = (mongoose.models.PantryItem as Model<IPantryItem>) ?? mongoose.model<IPantryItem>("PantryItem", PantryItemSchema)
