import mongoose, { Schema, type Model, type Types } from "mongoose"

/**
 * Perfil de acesso (`roles`, cargo do Perfix): permissões do catálogo (`src/lib/permissions/catalog.ts`) ou o coringa
 * `*` (administrador), escopos que ele restringe e a posição na hierarquia (0 = topo). Perfil `sistema` (criado na
 * primeira subida) não é excluído.
 */
export interface IRole {
    _id: Types.ObjectId
    nome: string
    slug: string
    descricao: string
    cor?: string | null
    permissoes: string[]
    escopos: string[]
    posicao: number
    ativo: boolean
    sistema: boolean
    createdAt: Date
    updatedAt: Date
}

const RoleSchema = new Schema<IRole>(
    {
        nome: { type: String, required: true, trim: true },
        slug: { type: String, required: true, trim: true, unique: true },
        descricao: { type: String, default: "" },
        cor: { type: String, default: null },
        permissoes: { type: [String], default: [] },
        escopos: { type: [String], default: [] },
        posicao: { type: Number, default: 0 },
        ativo: { type: Boolean, default: true },
        sistema: { type: Boolean, default: false },
    },
    { collection: "roles", timestamps: true },
)

export const Role: Model<IRole> = (mongoose.models.Role as Model<IRole>) ?? mongoose.model<IRole>("Role", RoleSchema)
