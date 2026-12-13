import mongoose, { Schema, type Model, type Types } from "mongoose"
import type { IRecipeRequest } from "./Recipe"

/**
 * Pedido ao Agente Chef (`recipe_generations`): criar uma receita ou ajustar uma existente. Some quando dá certo (a
 * receita ou a versão nova é gravada na mesma transação); com falha fica em `erro` até "Tentar novamente" ou
 * "Descartar". Uma geração em `processando` por pessoa (índice único parcial): é a regra "uma por vez".
 */

export const RECIPE_GENERATION_BUSY_INDEX = "recipe_generations_user_processing_unique"

export interface IRecipeGeneration {
    _id: Types.ObjectId
    userId: Types.ObjectId
    tipo: "criar" | "ajustar"
    receitaId: Types.ObjectId | null
    /** Ajuste: a versão sobre a qual o chef trabalhou (a nova só grava se ela ainda for a atual). */
    versaoBase: number | null
    pedido: IRecipeRequest
    ajuste: string | null
    status: "processando" | "erro"
    erro: string | null
    /** Id da tentativa em andamento: só ela grava o resultado. */
    tentativa: string | null
    processandoDesde: Date | null
    createdAt: Date
    updatedAt: Date
}

const RecipeGenerationSchema = new Schema<IRecipeGeneration>(
    {
        userId: { type: Schema.Types.ObjectId, required: true },
        tipo: { type: String, required: true, enum: ["criar", "ajustar"] },
        receitaId: { type: Schema.Types.ObjectId, default: null },
        versaoBase: { type: Number, default: null },
        pedido: { type: Schema.Types.Mixed, required: true },
        ajuste: { type: String, default: null },
        status: { type: String, required: true, enum: ["processando", "erro"] },
        erro: { type: String, default: null },
        tentativa: { type: String, default: null },
        processandoDesde: { type: Date, default: null },
    },
    { collection: "recipe_generations", timestamps: true },
)

RecipeGenerationSchema.index({ userId: 1 }, { name: RECIPE_GENERATION_BUSY_INDEX, unique: true, partialFilterExpression: { status: "processando" } })
RecipeGenerationSchema.index({ userId: 1, createdAt: -1 })
RecipeGenerationSchema.index({ status: 1, processandoDesde: 1 })

export const RecipeGeneration: Model<IRecipeGeneration> = (mongoose.models.RecipeGeneration as Model<IRecipeGeneration>) ?? mongoose.model<IRecipeGeneration>("RecipeGeneration", RecipeGenerationSchema)
