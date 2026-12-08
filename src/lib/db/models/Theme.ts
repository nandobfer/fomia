import mongoose, { Schema, type Model } from "mongoose"
import { THEME_ASSETS, type ThemeAsset } from "@/lib/theme/assets"

/**
 * Tema do app (`theme`, documento único `_id: "global"`), administrado na integração "Tema". `primaria` `null` = cor de
 * fábrica; arquivo ausente = padrão de fábrica (`public/brand/`). `version` protege só a cor contra edição concorrente.
 */
export interface ThemeAssetDoc {
    key: string
    contentType: string
    atualizadoEm: Date
}

export interface ITheme {
    _id: string
    primaria: string | null
    assets: Partial<Record<ThemeAsset, ThemeAssetDoc | null>>
    version: number
    updatedBy: string | null
    updatedAt: Date | null
}

const assetSchema = new Schema<ThemeAssetDoc>({ key: String, contentType: String, atualizadoEm: Date }, { _id: false })

const themeSchema = new Schema<ITheme>(
    {
        _id: { type: String, required: true },
        primaria: { type: String, default: null },
        assets: new Schema(Object.fromEntries(THEME_ASSETS.map((asset) => [asset, { type: assetSchema, default: null }])), { _id: false }),
        version: { type: Number, default: 0 },
        updatedBy: { type: String, default: null },
        updatedAt: { type: Date, default: null },
    },
    { collection: "theme", versionKey: false },
)

export const THEME_ID = "global"

export const Theme: Model<ITheme> = (mongoose.models.Theme as Model<ITheme>) ?? mongoose.model<ITheme>("Theme", themeSchema)
