import mongoose, { Schema, type Model, type Types } from "mongoose"

/**
 * Conta de acesso ao app (`users`): login por e-mail e senha (bcrypt) e/ou Google (`googleSub`), perfis do Perfix
 * (`roleIds`) e o aceite dos termos vigentes. `senhaHash` nunca sai do servidor (`select: false`).
 * `sessionVersion` sobe a cada "Sair": os JWTs emitidos antes deixam de valer na próxima leitura da sessão.
 */
export interface IUser {
    _id: Types.ObjectId
    nome: string
    email: string
    senhaHash?: string | null
    googleSub?: string | null
    roleIds: Types.ObjectId[]
    ativo: boolean
    ultimoAcesso?: Date | null
    sessionVersion: number
    aceiteTermos?: { versao: number; aceitoEm: Date } | null
    createdAt: Date
    updatedAt: Date
}

const UserSchema = new Schema<IUser>(
    {
        nome: { type: String, required: true, trim: true },
        email: { type: String, required: true, trim: true, lowercase: true, unique: true },
        senhaHash: { type: String, default: null, select: false },
        googleSub: { type: String, default: null },
        roleIds: { type: [Schema.Types.ObjectId], ref: "Role", default: [] },
        ativo: { type: Boolean, default: true },
        ultimoAcesso: { type: Date, default: null },
        sessionVersion: { type: Number, default: 0 },
        aceiteTermos: { type: { _id: false, versao: Number, aceitoEm: Date }, default: null },
    },
    { collection: "users", timestamps: true },
)

UserSchema.index({ googleSub: 1 }, { unique: true, partialFilterExpression: { googleSub: { $type: "string" } } })

export const User: Model<IUser> = (mongoose.models.User as Model<IUser>) ?? mongoose.model<IUser>("User", UserSchema)
