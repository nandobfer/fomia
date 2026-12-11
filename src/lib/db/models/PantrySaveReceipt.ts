import mongoose, { Schema, type Model, type Types } from "mongoose"

/** Por quanto tempo a confirmação do "gravado" fica consultável (a tela que perdeu o Pusher a lê logo depois). */
export const PANTRY_SAVE_RECEIPT_TTL_SECONDS = 24 * 60 * 60

/**
 * Confirmação do "Adicionar produto" gravado direto (`pantry_save_receipts`, FOM-10): o envio é apagado ao gravar, então
 * a tela sem Pusher lê aqui, pelo id do envio, o produto, as embalagens somadas e as fotos que passaram do teto. Gravada
 * na mesma transação que soma no produto; some sozinha depois de um dia (índice TTL).
 */
export interface IPantrySaveReceipt {
    _id: Types.ObjectId
    userId: Types.ObjectId
    envioId: string
    itemId: string
    embalagens: number
    fotosDescartadas: number
    createdAt: Date
}

const PantrySaveReceiptSchema = new Schema<IPantrySaveReceipt>(
    {
        userId: { type: Schema.Types.ObjectId, required: true },
        envioId: { type: String, required: true },
        itemId: { type: String, required: true },
        embalagens: { type: Number, required: true },
        fotosDescartadas: { type: Number, default: 0 },
        createdAt: { type: Date, default: () => new Date() },
    },
    { collection: "pantry_save_receipts" },
)

PantrySaveReceiptSchema.index({ userId: 1, envioId: 1 })
PantrySaveReceiptSchema.index({ createdAt: 1 }, { expireAfterSeconds: PANTRY_SAVE_RECEIPT_TTL_SECONDS })

export const PantrySaveReceipt: Model<IPantrySaveReceipt> = (mongoose.models.PantrySaveReceipt as Model<IPantrySaveReceipt>) ?? mongoose.model<IPantrySaveReceipt>("PantrySaveReceipt", PantrySaveReceiptSchema)
