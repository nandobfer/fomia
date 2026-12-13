import mongoose, { Schema, type Model, type Types } from "mongoose"

/** Última escolha da pessoa no pedido (`recipe_preferences`): restrições (chaves), porções e a opção de vencimento. */
export interface IRecipePreference {
    _id: Types.ObjectId
    userId: Types.ObjectId
    restricoes: string[]
    porcoes: number
    priorizarVencimento: boolean
    createdAt: Date
    updatedAt: Date
}

const RecipePreferenceSchema = new Schema<IRecipePreference>(
    {
        userId: { type: Schema.Types.ObjectId, required: true, unique: true },
        restricoes: { type: [String], default: [] },
        porcoes: { type: Number, required: true },
        priorizarVencimento: { type: Boolean, default: false },
    },
    { collection: "recipe_preferences", timestamps: true },
)

export const RecipePreference: Model<IRecipePreference> = (mongoose.models.RecipePreference as Model<IRecipePreference>) ?? mongoose.model<IRecipePreference>("RecipePreference", RecipePreferenceSchema)
