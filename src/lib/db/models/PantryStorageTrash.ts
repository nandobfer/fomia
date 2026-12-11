import mongoose, { Schema, type Model, type Types } from "mongoose"

/**
 * Fotos da despensa a apagar do Storage (`pantry_storage_trash`). A chave entra aqui junto com a remoção da referência
 * (mesma transação) e só sai quando o Storage confirma a exclusão; a rotina diária tenta de novo as que falharam.
 */
export interface IPantryStorageTrash {
    _id: Types.ObjectId
    key: string
    userId: string
    tentativas: number
    /**
     * Reserva de uma foto do item ainda subindo (FOM-11): a rotina diária só apaga depois desta data. Some na mesma
     * transação que grava a foto no item; se a gravação não acontece, a chave órfã é apagada depois do prazo.
     */
    liberarEm?: Date | null
    /** Token do envio dono da reserva; a limpeza o zera ao reivindicar a linha antes de apagar o objeto. */
    reserva?: string | null
    createdAt: Date
    updatedAt: Date
}

const PantryStorageTrashSchema = new Schema<IPantryStorageTrash>(
    {
        key: { type: String, required: true },
        userId: { type: String, required: true },
        tentativas: { type: Number, default: 0 },
        liberarEm: { type: Date, default: null },
        reserva: { type: String, default: null },
    },
    { collection: "pantry_storage_trash", timestamps: true },
)

PantryStorageTrashSchema.index({ key: 1 })

export const PantryStorageTrash: Model<IPantryStorageTrash> = (mongoose.models.PantryStorageTrash as Model<IPantryStorageTrash>) ?? mongoose.model<IPantryStorageTrash>("PantryStorageTrash", PantryStorageTrashSchema)
