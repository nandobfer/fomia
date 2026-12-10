import mongoose, { Schema, type Model } from "mongoose"
import type { AcaoAuditoria } from "./AuditLog"

/**
 * Auditoria pendente (`pending_audits`): o evento gravado NA MESMA transação da mudança que ele descreve, com chave
 * determinística. A coleção de auditoria (`audit_logs`) é capped e não aceita escrita em transação; o evento sai daqui
 * para lá depois (`flushPendingAudits`), e uma falha no meio fica para a próxima tentativa sem se perder nem duplicar.
 */
export interface IPendingAudit {
    chave: string
    userId: string
    entidade: string
    entidadeId: string
    acao: AcaoAuditoria
    antes?: Record<string, unknown>
    depois?: Record<string, unknown>
    criadoEm: Date
}

const PendingAuditSchema = new Schema<IPendingAudit>(
    {
        chave: { type: String, required: true, unique: true },
        userId: { type: String, required: true },
        entidade: { type: String, required: true },
        entidadeId: { type: String, required: true },
        acao: { type: String, required: true },
        antes: { type: Schema.Types.Mixed },
        depois: { type: Schema.Types.Mixed },
        criadoEm: { type: Date, required: true },
    },
    { collection: "pending_audits" },
)

export const PendingAudit: Model<IPendingAudit> = (mongoose.models.PendingAudit as Model<IPendingAudit>) ?? mongoose.model<IPendingAudit>("PendingAudit", PendingAuditSchema)
