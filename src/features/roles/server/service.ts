import { Types } from "mongoose"
import { DomainError } from "@/lib/api/route"
import { recordAudit } from "@/lib/audit/record"
import { dbConnect } from "@/lib/db"
import { AuthSettings, AUTH_SETTINGS_ID } from "@/lib/db/models/AuthSettings"
import { Role, type IRole } from "@/lib/db/models/Role"
import { User } from "@/lib/db/models/User"
import { publishAppEvent } from "@/lib/pusher/channels"
import { ALL_PERMISSION_KEYS, WILDCARD } from "@/lib/permissions/catalog"
import type { RoleInput } from "../schemas"
import type { RoleDto } from "../types"
import { ROLES_UPDATED_EVENT } from "../constants"

/**
 * Perfis de acesso (Administração › Perfis, cargos do Perfix). Regras:
 * - o perfil de acesso total (`*`, o Administrador) não é editado nem excluído;
 * - só chaves do catálogo (`src/lib/permissions/catalog.ts`) são aceitas; o coringa não é atribuível pela tela;
 * - perfil do sistema, em uso por alguma conta ou escolhido como perfil padrão do cadastro não é excluído.
 */

const NOT_FOUND = () => new DomainError(404, "Perfil não encontrado", "NOT_FOUND")
const KNOWN = new Set<string>(ALL_PERMISSION_KEYS)

const slugify = (value: string) =>
    value
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-+|-+$/g, "") || "perfil"

function toDto(role: IRole, usuarios: number): RoleDto {
    return {
        id: String(role._id),
        nome: role.nome,
        slug: role.slug,
        descricao: role.descricao,
        permissoes: role.permissoes,
        acessoTotal: role.permissoes.includes(WILDCARD),
        ativo: role.ativo,
        sistema: role.sistema,
        posicao: role.posicao,
        usuarios,
    }
}

function assertPermissions(keys: readonly string[]) {
    const unknown = keys.filter((key) => !KNOWN.has(key))
    if (unknown.length) throw new DomainError(400, "Permissão desconhecida", "INVALID_PERMISSION", { unknown })
}

async function usage(): Promise<Map<string, number>> {
    const rows = await User.aggregate<{ _id: Types.ObjectId; total: number }>([{ $unwind: "$roleIds" }, { $group: { _id: "$roleIds", total: { $sum: 1 } } }])
    return new Map(rows.map((row) => [String(row._id), row.total]))
}

export async function listRoles(): Promise<RoleDto[]> {
    await dbConnect()
    const [roles, counts] = await Promise.all([Role.find({}).sort({ posicao: 1, nome: 1 }).lean<IRole[]>(), usage()])
    return roles.map((role) => toDto(role, counts.get(String(role._id)) ?? 0))
}

async function findEditable(id: string): Promise<IRole> {
    if (!Types.ObjectId.isValid(id)) throw NOT_FOUND()
    const role = await Role.findById(id).lean<IRole>()
    if (!role) throw NOT_FOUND()
    if (role.permissoes.includes(WILDCARD)) throw new DomainError(400, "O perfil de acesso total não pode ser alterado.", "ROLE_LOCKED")
    return role
}

export async function createRole(input: RoleInput, actorId: string): Promise<RoleDto> {
    assertPermissions(input.permissoes)
    await dbConnect()
    const base = slugify(input.nome)
    let slug = base
    for (let n = 2; await Role.exists({ slug }); n++) slug = `${base}-${n}`
    const last = await Role.findOne({}).sort({ posicao: -1 }).select({ posicao: 1 }).lean<IRole>()
    const role = await Role.create({ nome: input.nome, slug, descricao: input.descricao, permissoes: input.permissoes, ativo: input.ativo, posicao: (last?.posicao ?? 0) + 1 })
    await recordAudit({ userId: actorId, entidade: "Perfil", entidadeId: String(role._id), acao: "CRIAR", depois: { nome: role.nome, permissoes: role.permissoes, ativo: role.ativo } })
    await publishAppEvent(ROLES_UPDATED_EVENT, { id: String(role._id) })
    return toDto(role.toObject(), 0)
}

export async function updateRole(id: string, input: RoleInput, actorId: string): Promise<RoleDto> {
    assertPermissions(input.permissoes)
    await dbConnect()
    const before = await findEditable(id)
    await Role.updateOne({ _id: before._id }, { $set: { nome: input.nome, descricao: input.descricao, permissoes: input.permissoes, ativo: input.ativo } })
    const after = (await Role.findById(id).lean<IRole>())!
    await recordAudit({
        userId: actorId,
        entidade: "Perfil",
        entidadeId: id,
        acao: "ATUALIZAR",
        antes: { nome: before.nome, permissoes: before.permissoes, ativo: before.ativo },
        depois: { nome: after.nome, permissoes: after.permissoes, ativo: after.ativo },
    })
    await publishAppEvent(ROLES_UPDATED_EVENT, { id })
    return toDto(after, (await usage()).get(id) ?? 0)
}

export async function deleteRole(id: string, actorId: string): Promise<void> {
    await dbConnect()
    const role = await findEditable(id)
    if (role.sistema) throw new DomainError(400, "Perfil do sistema não pode ser excluído. Desative-o, se preferir.", "ROLE_SYSTEM")
    if (await User.exists({ roleIds: role._id })) throw new DomainError(409, "Há contas com este perfil. Tire o perfil delas antes de excluir.", "ROLE_IN_USE")
    if (await AuthSettings.exists({ _id: AUTH_SETTINGS_ID, defaultRoleId: role._id })) throw new DomainError(409, "Este é o perfil padrão do cadastro. Troque-o em Integrações › Perfix antes de excluir.", "ROLE_DEFAULT")
    await Role.deleteOne({ _id: role._id })
    await recordAudit({ userId: actorId, entidade: "Perfil", entidadeId: id, acao: "EXCLUIR", antes: { nome: role.nome, permissoes: role.permissoes } })
    await publishAppEvent(ROLES_UPDATED_EVENT, { id })
}
