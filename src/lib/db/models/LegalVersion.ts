import mongoose, { Schema, type Model } from "mongoose"

/**
 * Versões dos termos de uso e da política de privacidade (`legal_versions`, recurso global do app), publicadas
 * na integração "Termos e privacidade". Cada publicação é imutável; a vigente é a de
 * maior `versao`. O índice único de `versao` resolve a publicação concorrente (a segunda recebe 409).
 */
export interface ILegalVersion {
    versao: number
    termosDeUso: string
    politicaPrivacidade: string
    notas: string
    publicadoPor: string
    publicadoEm: Date
}

const legalVersionSchema = new Schema<ILegalVersion>(
    {
        versao: { type: Number, required: true, immutable: true },
        termosDeUso: { type: String, required: true, immutable: true },
        politicaPrivacidade: { type: String, required: true, immutable: true },
        notas: { type: String, default: "", immutable: true },
        publicadoPor: { type: String, required: true, immutable: true },
        publicadoEm: { type: Date, required: true, immutable: true },
    },
    { collection: "legal_versions", versionKey: false },
)
legalVersionSchema.index({ versao: 1 }, { unique: true })

export const LegalVersion: Model<ILegalVersion> =
    (mongoose.models.LegalVersion as Model<ILegalVersion>) || mongoose.model<ILegalVersion>("LegalVersion", legalVersionSchema)
