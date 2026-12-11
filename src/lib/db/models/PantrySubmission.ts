import mongoose, { Schema, type Model, type Types } from "mongoose"
import { PANTRY_SUBMISSION_MODES, type PantrySubmissionMode } from "@/features/despensa/constants"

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
    /** Códigos de barras lidos no aparelho antes do upload (validados no servidor). */
    codigos?: string[]
    /** Foto do produto novo de um item da nota (chave do item no depara); `tipo` = `embalagem`. */
    itemNota?: string | null
}

/** Item extraído da nota fiscal (o `item` é validado por Zod na leitura e de novo ao montar o DTO). */
export interface IPantryNotaLine {
    chave: string
    descricao: string
    codigo: string | null
    quantidadeNota: number | null
    unidadeNota: string | null
    valor: number | null
    item: Record<string, unknown>
}

/** Leitura do produto novo de um item da nota (depara): só a `tentativa` em curso grava o resultado. */
export interface IPantryDeparaReading {
    chave: string
    status: "processando" | "pronto" | "vazio" | "erro"
    tentativa: string | null
    processandoDesde: Date | null
    item: Record<string, unknown> | null
    existenteId: string | null
    /** Ids das fotos do item lidas nesta leitura: se as fotos mudarem, o resultado deixa de valer. */
    fotos?: string[]
    /**
     * Identidade da leitura (a tentativa que a produziu; fica depois de ela terminar): o produto lido e o vínculo vindo
     * dela levam este id, e uma leitura nova (mesmo das mesmas fotos) invalida os anteriores.
     */
    id?: string | null
}

export interface IPantrySubmission {
    _id: Types.ObjectId
    userId: Types.ObjectId
    status: PantrySubmissionStatus
    /** Tipo decidido ao pedir a leitura (`texto`, `produto` ou `nota`); envio antigo sem ele vale `texto`. */
    modo?: PantrySubmissionMode | null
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
    /** Itens da nota (tipo `nota`, em conferência: o depara). */
    linhasNota?: IPantryNotaLine[]
    deparaLeituras?: IPantryDeparaReading[]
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
        codigos: { type: [String], default: [] },
        itemNota: { type: String, default: null },
    },
    { _id: false },
)

const PantrySubmissionSchema = new Schema<IPantrySubmission>(
    {
        userId: { type: Schema.Types.ObjectId, required: true },
        status: { type: String, required: true, enum: PANTRY_SUBMISSION_STATUSES, default: "rascunho" },
        modo: { type: String, enum: [...PANTRY_SUBMISSION_MODES, null], default: null },
        texto: { type: String, default: "" },
        fotos: { type: [PhotoSchema], default: [] },
        propostas: { type: Schema.Types.Mixed, default: () => [] },
        semItens: { type: Boolean, default: false },
        erro: { type: String, default: null },
        processandoDesde: { type: Date, default: null },
        revisao: { type: Number, default: 0 },
        tentativa: { type: String, default: null },
        linhasNota: { type: Schema.Types.Mixed, default: () => [] },
        deparaLeituras: { type: Schema.Types.Mixed, default: () => [] },
    },
    { collection: "pantry_submissions", timestamps: true },
)

// Um envio aberto por pessoa (todo documento existente está aberto: salvar e cancelar apagam o envio).
PantrySubmissionSchema.index({ userId: 1 }, { unique: true })
PantrySubmissionSchema.index({ status: 1, updatedAt: 1 })

export const PantrySubmission: Model<IPantrySubmission> = (mongoose.models.PantrySubmission as Model<IPantrySubmission>) ?? mongoose.model<IPantrySubmission>("PantrySubmission", PantrySubmissionSchema)
