import mongoose, { Schema, type Model, type Types } from "mongoose"

/**
 * Envio à IA da Minha despensa (`pantry_submissions`): no máximo UM aberto por pessoa. Guarda o texto, as fotos (só
 * as chaves no Storage S3) e, depois da leitura, os itens propostos para a conferência. Some ao salvar ou cancelar.
 */
export const PANTRY_SUBMISSION_STATUSES = ["rascunho", "processando", "conferencia", "erro"] as const
export type PantrySubmissionStatus = (typeof PANTRY_SUBMISSION_STATUSES)[number]

export interface IPantrySubmissionPhoto {
    id: string
    key: string
    tipo: "nota" | "embalagem"
    mediaType: string
    nome: string
    /** Só nas fotos do produto escaneado (escaneador): frente da embalagem ou rótulo. O `tipo` continua `embalagem`. */
    papel?: "embalagem" | "rotulo" | null
}

export interface IPantrySubmission {
    _id: Types.ObjectId
    userId: Types.ObjectId
    status: PantrySubmissionStatus
    texto: string
    fotos: IPantrySubmissionPhoto[]
    /** Itens propostos (formato `ReviewItem`, validado por Zod antes de gravar). */
    propostas: Record<string, unknown>[]
    /** A última leitura não identificou nenhum item. */
    semItens: boolean
    /** Falha da última leitura (texto curto, sem conteúdo do envio). */
    erro: string | null
    processandoDesde: Date | null
    /** Sobe a cada mudança: salvar e cancelar só valem sobre a revisão que a tela mostrou. */
    revisao: number
    /** Id da leitura em andamento: só ela grava o resultado (uma leitura expirada não sobrescreve a nova). */
    tentativa: string | null
    /** Código de barras do produto escaneado que entrou neste envio (escaneador); imposto ao item marcado ao salvar. */
    codigoEscaneado?: string | null
    createdAt: Date
    updatedAt: Date
}

const PhotoSchema = new Schema<IPantrySubmissionPhoto>(
    {
        id: { type: String, required: true },
        key: { type: String, required: true },
        tipo: { type: String, required: true, enum: ["nota", "embalagem"] },
        mediaType: { type: String, required: true },
        nome: { type: String, default: "" },
        papel: { type: String, enum: ["embalagem", "rotulo", null], default: undefined },
    },
    { _id: false },
)

const PantrySubmissionSchema = new Schema<IPantrySubmission>(
    {
        userId: { type: Schema.Types.ObjectId, required: true },
        status: { type: String, required: true, enum: PANTRY_SUBMISSION_STATUSES, default: "rascunho" },
        texto: { type: String, default: "" },
        fotos: { type: [PhotoSchema], default: [] },
        propostas: { type: Schema.Types.Mixed, default: () => [] },
        semItens: { type: Boolean, default: false },
        erro: { type: String, default: null },
        processandoDesde: { type: Date, default: null },
        revisao: { type: Number, default: 0 },
        tentativa: { type: String, default: null },
        codigoEscaneado: { type: String, default: null },
    },
    { collection: "pantry_submissions", timestamps: true },
)

// Um envio aberto por pessoa (todo documento existente está aberto: salvar e cancelar apagam o envio).
PantrySubmissionSchema.index({ userId: 1 }, { unique: true })
PantrySubmissionSchema.index({ status: 1, updatedAt: 1 })

export const PantrySubmission: Model<IPantrySubmission> = (mongoose.models.PantrySubmission as Model<IPantrySubmission>) ?? mongoose.model<IPantrySubmission>("PantrySubmission", PantrySubmissionSchema)
