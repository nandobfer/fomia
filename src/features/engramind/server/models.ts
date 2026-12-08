import mongoose, { Schema, type Model } from "mongoose"

/**
 * Coleções do Engramind no app: o estado da integração (`engramind_state`, documento único), a fila temporária das
 * gravações não entregues (`engramind_pending_writes`) e os eventos de webhook já vistos (`engramind_webhook_events`,
 * 24 h, para descartar repetidos).
 */

export interface IEngramindState {
    _id: string
    bootstrap: unknown
    agentTokenId: string | null
    webhookPending: boolean
    bootstrapLease: { owner: string; until: Date } | null
    pendingWrites: { lastRunAt: Date; lastResult: { delivered: number; failed: number; remaining: number } } | null
}

const stateSchema = new Schema<IEngramindState>(
    {
        _id: { type: String, required: true },
        bootstrap: { type: Schema.Types.Mixed, default: null },
        agentTokenId: { type: String, default: null },
        webhookPending: { type: Boolean, default: false },
        bootstrapLease: { type: Schema.Types.Mixed, default: null },
        pendingWrites: { type: Schema.Types.Mixed, default: null },
    },
    { collection: "engramind_state", versionKey: false, minimize: false },
)

export const ENGRAMIND_STATE_ID = "global"
export const EngramindState: Model<IEngramindState> = (mongoose.models.EngramindState as Model<IEngramindState>) ?? mongoose.model<IEngramindState>("EngramindState", stateSchema)

export type PendingOp = "upsert" | "update" | "archive"

export interface IPendingWrite {
    _id: string
    channel: string
    op: PendingOp
    /** `upsert`: a `key` da memória; `update`/`archive`: o id da memória. */
    target: string
    /** `upsert`: corpo de `POST /v1/memories` (texto, categoria...); `update`: o corpo do `PATCH`. */
    body: Record<string, unknown>
    attempts: number
    lastError: string | null
    /** Recusa definitiva (validação): fica visível na tela da integração até ser descartada. */
    failed: boolean
    createdAt: Date
    updatedAt: Date
}

const pendingSchema = new Schema<IPendingWrite>(
    {
        _id: { type: String, required: true },
        channel: { type: String, required: true },
        op: { type: String, enum: ["upsert", "update", "archive"], required: true },
        target: { type: String, required: true },
        body: { type: Schema.Types.Mixed, default: () => ({}) },
        attempts: { type: Number, default: 0 },
        lastError: { type: String, default: null },
        failed: { type: Boolean, default: false },
    },
    { collection: "engramind_pending_writes", timestamps: true, versionKey: false, minimize: false },
)
pendingSchema.index({ failed: 1, createdAt: 1 })

export const PendingWrite: Model<IPendingWrite> = (mongoose.models.EngramindPendingWrite as Model<IPendingWrite>) ?? mongoose.model<IPendingWrite>("EngramindPendingWrite", pendingSchema)

export interface IEngramindWebhookEvent {
    _id: string
    type: string
    receivedAt: Date
}

const webhookSchema = new Schema<IEngramindWebhookEvent>(
    { _id: { type: String, required: true }, type: String, receivedAt: { type: Date, default: Date.now, expires: 24 * 60 * 60 } },
    { collection: "engramind_webhook_events", versionKey: false },
)

export const EngramindWebhookEvent: Model<IEngramindWebhookEvent> =
    (mongoose.models.EngramindWebhookEvent as Model<IEngramindWebhookEvent>) ?? mongoose.model<IEngramindWebhookEvent>("EngramindWebhookEvent", webhookSchema)
