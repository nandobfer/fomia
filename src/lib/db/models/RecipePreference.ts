import mongoose, { Schema, type Model, type Types } from "mongoose"

/**
 * Última escolha da pessoa no pedido (`recipe_preferences`): restrições (chave + o rótulo que ela viu ao escolher),
 * porções e a opção de vencimento. O rótulo descarta a escolha quando o admin renomeia a opção.
 */
export interface IRecipePreference {
    _id: Types.ObjectId
    userId: Types.ObjectId
    restricoes: { chave: string; rotulo: string }[]
    porcoes: number
    priorizarVencimento: boolean
    createdAt: Date
    updatedAt: Date
}

const RecipePreferenceSchema = new Schema<IRecipePreference>(
    {
        userId: { type: Schema.Types.ObjectId, required: true, unique: true },
        restricoes: { type: [{ _id: false, chave: { type: String, required: true }, rotulo: { type: String, required: true } }], default: [] },
        porcoes: { type: Number, required: true },
        priorizarVencimento: { type: Boolean, default: false },
    },
    { collection: "recipe_preferences", timestamps: true },
)

export const RecipePreference: Model<IRecipePreference> = (mongoose.models.RecipePreference as Model<IRecipePreference>) ?? mongoose.model<IRecipePreference>("RecipePreference", RecipePreferenceSchema)
