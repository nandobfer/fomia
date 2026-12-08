import mongoose, { Schema, type Model, type Types } from "mongoose"

/**
 * Regras de cadastro (`auth_settings`, documento único `global`): o perfil padrão de quem se cadastra sozinho
 * (`null` = cadastro fechado) com versão otimista (409 quando outra pessoa salvou antes). Editado em
 * Integrações › Perfix.
 */
export interface IAuthSettings {
    _id: string
    defaultRoleId: Types.ObjectId | null
    version: number
    updatedBy?: string | null
    updatedAt?: Date
}

export const AUTH_SETTINGS_ID = "global"

const AuthSettingsSchema = new Schema<IAuthSettings>(
    {
        _id: { type: String, required: true },
        defaultRoleId: { type: Schema.Types.ObjectId, ref: "Role", default: null },
        version: { type: Number, default: 0 },
        updatedBy: { type: String, default: null },
        updatedAt: { type: Date, default: null },
    },
    { collection: "auth_settings", versionKey: false },
)

export const AuthSettings: Model<IAuthSettings> = (mongoose.models.AuthSettings as Model<IAuthSettings>) ?? mongoose.model<IAuthSettings>("AuthSettings", AuthSettingsSchema)
