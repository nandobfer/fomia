import { Types } from "mongoose"
import { DomainError } from "@/lib/api/route"
import { recordAudit } from "@/lib/audit/record"
import { dbConnect } from "@/lib/db"
import { Role, type IRole } from "@/lib/db/models/Role"
import { User, type IUser } from "@/lib/db/models/User"
import { publishAppEvent } from "@/lib/pusher/channels"
import { ADMIN_ROLE_SLUG } from "@/lib/permissions/catalog"
import type { UserUpdateInput } from "../schemas"
import type { UserDto } from "../types"
import { USERS_UPDATED_EVENT } from "../constants"

/**
 * Contas de acesso (Administração › Usuários): listar e editar nome, perfis e se a conta está ativa. Regras:
 * - ninguém desativa a si mesmo nem tira de si o perfil administrador;
 * - sempre sobra ao menos UMA conta ativa com o perfil administrador;
 * - desativar encerra as sessões da conta (`sessionVersion`).
 */

const LAST_ADMIN_MESSAGE = "O app precisa de ao menos uma conta ativa com o perfil Administrador."

function toDto(user: IUser): UserDto {
    return {
        id: String(user._id),
        nome: user.nome,
        email: user.email,
        roleIds: user.roleIds.map(String),
        ativo: user.ativo,
        google: Boolean(user.googleSub),
        ultimoAcesso: user.ultimoAcesso ? user.ultimoAcesso.toISOString() : null,
        createdAt: user.createdAt.toISOString(),
    }
}

export async function listUsers(): Promise<UserDto[]> {
    await dbConnect()
    const users = await User.find({}).sort({ nome: 1 }).lean<IUser[]>()
    return users.map(toDto)
}

async function adminRoleId(): Promise<string | null> {
    const role = await Role.findOne({ slug: ADMIN_ROLE_SLUG }).select("_id").lean<IRole>()
    return role ? String(role._id) : null
}

export async function updateUser(id: string, input: UserUpdateInput, actorId: string): Promise<UserDto> {
    if (!Types.ObjectId.isValid(id)) throw new DomainError(404, "Usuário não encontrado", "NOT_FOUND")
    await dbConnect()
    const before = await User.findById(id).lean<IUser>()
    if (!before) throw new DomainError(404, "Usuário não encontrado", "NOT_FOUND")

    const roleIds = [...new Set(input.roleIds)]
    const existing = await Role.countDocuments({ _id: { $in: roleIds } })
    if (existing !== roleIds.length) throw new DomainError(400, "Perfil inexistente na seleção", "INVALID_ROLE")

    const adminId = await adminRoleId()
    const losesAdmin = Boolean(adminId) && before.roleIds.map(String).includes(adminId!) && (!roleIds.includes(adminId!) || !input.ativo)
    if (id === actorId && (!input.ativo || losesAdmin)) throw new DomainError(400, "Você não pode desativar a própria conta nem tirar dela o perfil Administrador.", "SELF_LOCKOUT")
    if (losesAdmin && (await User.countDocuments({ _id: { $ne: before._id }, ativo: true, roleIds: new Types.ObjectId(adminId!) })) === 0) throw new DomainError(409, LAST_ADMIN_MESSAGE, "LAST_ADMIN")

    const deactivated = before.ativo && !input.ativo
    await User.updateOne(
        { _id: before._id },
        { $set: { nome: input.nome, roleIds: roleIds.map((roleId) => new Types.ObjectId(roleId)), ativo: input.ativo }, ...(deactivated ? { $inc: { sessionVersion: 1 } } : {}) },
    )
    const after = (await User.findById(id).lean<IUser>())!
    await recordAudit({
        userId: actorId,
        entidade: "Usuario",
        entidadeId: id,
        acao: "ATUALIZAR",
        antes: { nome: before.nome, roleIds: before.roleIds.map(String), ativo: before.ativo },
        depois: { nome: after.nome, roleIds: after.roleIds.map(String), ativo: after.ativo },
    })
    await publishAppEvent(USERS_UPDATED_EVENT, { id })
    return toDto(after)
}
