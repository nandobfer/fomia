import mongoose, { Schema, type Model, type Types } from "mongoose"

/**
 * Receita do livro da pessoa (`recipes`). Privada da dona (`userId`): toda leitura e escrita filtra por ela. O conteúdo
 * atual fica em `atual` (o card e o detalhe) e todas as versões em `versoes` (nada é apagado; restaurar cria outra).
 * O conteúdo é validado pelo app antes de gravar (`validateChefAnswer`), por isso aqui fica como objeto livre.
 */

export interface IRecipeRestriction {
    chave: string
    rotulo: string
}

export interface IRecipeRequest {
    texto: string
    restricoes: IRecipeRestriction[]
    porcoes: number
    slider: number
    priorizarVencimento: boolean
}

export interface IRecipeIngredient {
    id: string
    nome: string
    quantidade: number | null
    medida: string
    origem: "despensa" | "basico" | "comprar"
    itemId: string | null
    nomeItem: string | null
    consumoEmbalagens: number | null
    embalagem: string | null
    validade: string | null
}

export interface IRecipeContent {
    titulo: string
    descricao: string
    porcoes: number
    tempoPreparoMin: number
    ingredientes: IRecipeIngredient[]
    passos: { numero: number; texto: string; usa: string[] }[]
}

export interface IRecipeVersion {
    numero: number
    criadaEm: Date
    origem: "gerada" | "ajuste" | "restaurada"
    pedidoAjuste: string | null
    restauradaDe: number | null
    oQueMudou: string | null
    conteudo: IRecipeContent
}

export interface IRecipe {
    _id: Types.ObjectId
    userId: Types.ObjectId
    titulo: string
    tituloNormalizado: string
    restricoes: IRecipeRestriction[]
    restricoesChaves: string[]
    pedido: IRecipeRequest
    /** Número da versão atual: o token da concorrência otimista de ajustar e restaurar. */
    versaoAtual: number
    atual: IRecipeContent
    versoes: IRecipeVersion[]
    nota: number | null
    cozinhadaVezes: number
    ultimaVezCozinhada: Date | null
    createdAt: Date
    updatedAt: Date
}

const RestrictionSchema = new Schema<IRecipeRestriction>({ chave: { type: String, required: true }, rotulo: { type: String, required: true } }, { _id: false })

const VersionSchema = new Schema<IRecipeVersion>(
    {
        numero: { type: Number, required: true },
        criadaEm: { type: Date, required: true },
        origem: { type: String, required: true, enum: ["gerada", "ajuste", "restaurada"] },
        pedidoAjuste: { type: String, default: null },
        restauradaDe: { type: Number, default: null },
        oQueMudou: { type: String, default: null },
        conteudo: { type: Schema.Types.Mixed, required: true },
    },
    { _id: false },
)

const RecipeSchema = new Schema<IRecipe>(
    {
        userId: { type: Schema.Types.ObjectId, required: true },
        titulo: { type: String, required: true, trim: true },
        tituloNormalizado: { type: String, required: true },
        restricoes: { type: [RestrictionSchema], default: [] },
        restricoesChaves: { type: [String], default: [] },
        pedido: { type: Schema.Types.Mixed, required: true },
        versaoAtual: { type: Number, required: true, min: 1 },
        atual: { type: Schema.Types.Mixed, required: true },
        versoes: { type: [VersionSchema], default: [] },
        nota: { type: Number, default: null, min: 1, max: 5 },
        cozinhadaVezes: { type: Number, default: 0 },
        ultimaVezCozinhada: { type: Date, default: null },
    },
    { collection: "recipes", timestamps: true },
)

RecipeSchema.index({ userId: 1, createdAt: -1, _id: -1 })
RecipeSchema.index({ userId: 1, nota: -1, createdAt: -1, _id: -1 })
RecipeSchema.index({ userId: 1, restricoesChaves: 1 })

export const Recipe: Model<IRecipe> = (mongoose.models.Recipe as Model<IRecipe>) ?? mongoose.model<IRecipe>("Recipe", RecipeSchema)
