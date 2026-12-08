import mongoose, { Schema, type Model } from "mongoose"

/**
 * Versões da página de apresentação (`landing_versions`), publicadas na integração "Landing Page". Cada publicação é
 * imutável com o conteúdo inteiro; a vigente é a de maior `versao`. O índice único de `versao` resolve a publicação
 * concorrente (a segunda recebe 409).
 */
export interface ILandingVersion {
    versao: number
    conteudo: unknown
    notas: string
    publicadoPor: string
    publicadoEm: Date
}

const landingVersionSchema = new Schema<ILandingVersion>(
    {
        versao: { type: Number, required: true, immutable: true },
        conteudo: { type: Schema.Types.Mixed, required: true, immutable: true },
        notas: { type: String, default: "", immutable: true },
        publicadoPor: { type: String, required: true, immutable: true },
        publicadoEm: { type: Date, required: true, immutable: true },
    },
    { collection: "landing_versions", versionKey: false, minimize: false },
)

landingVersionSchema.index({ versao: 1 }, { unique: true })

export const LandingVersion: Model<ILandingVersion> = (mongoose.models.LandingVersion as Model<ILandingVersion>) || mongoose.model<ILandingVersion>("LandingVersion", landingVersionSchema)
