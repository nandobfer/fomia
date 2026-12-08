import { Types } from "mongoose"
import type { PerfixSignupSettingsDto, PerfixSignupSettingsInput } from "@nandobfer/integracoes/perfix"
import { DomainError } from "@/lib/api/route"
import { recordAudit } from "@/lib/audit/record"
import { dbConnect } from "@/lib/db"
import { AuthSettings, AUTH_SETTINGS_ID, type IAuthSettings } from "@/lib/db/models/AuthSettings"
import { Role, type IRole } from "@/lib/db/models/Role"
import { WILDCARD } from "@/lib/permissions/catalog"
import { currentLegalVersion } from "@/features/legal/server/current"

/**
 * Perfil padrão de quem se cadastra sozinho (Integrações › Perfix). `null` = cadastro fechado. O perfil precisa estar
 * ativo e não pode ser o de acesso total (ninguém vira administrador pelo cadastro). Versão otimista: 409 quando outra
 * pessoa salvou antes.
 */

export const NO_TERMS_REASON = "Publique os termos de uso e a política de privacidade em Integrações › Termos para abrir os cadastros."

const eligible = (role: Pick<IRole, "ativo" | "permissoes">) => role.ativo && !role.permissoes.includes(WILDCARD)

async function readDoc(): Promise<IAuthSettings | null> {
    await dbConnect()
    return AuthSettings.findById(AUTH_SETTINGS_ID).lean<IAuthSettings>()
}

/** Id do perfil padrão quando ele existe e é elegível; senão `null` (cadastro fechado). */
export async function defaultSignupRoleId(): Promise<string | null> {
    const doc = await readDoc()
    if (!doc?.defaultRoleId) return null
    const role = await Role.findById(doc.defaultRoleId).select({ ativo: 1, permissoes: 1 }).lean<IRole>()
    return role && eligible(role) ? String(doc.defaultRoleId) : null
}

export async function readSignupSettings(): Promise<PerfixSignupSettingsDto> {
    const [doc, roles, terms] = await Promise.all([readDoc(), Role.find({}).sort({ posicao: 1 }).lean<IRole[]>(), currentLegalVersion({ fresh: true })])
    const options = roles.filter(eligible)
    const current = doc?.defaultRoleId ? String(doc.defaultRoleId) : null
    return {
        defaultRoleId: current && options.some((role) => String(role._id) === current) ? current : null,
        version: doc?.version ?? 0,
        roleOptions: options.map((role) => ({ id: String(role._id), nome: role.nome })),
        closedReason: terms ? null : NO_TERMS_REASON,
    }
}

export async function updateSignupSettings(input: PerfixSignupSettingsInput, actorId: string): Promise<{ defaultRoleId: string | null; version: number }> {
    await dbConnect()
    if (input.defaultRoleId !== null) {
        if (!Types.ObjectId.isValid(input.defaultRoleId)) throw new DomainError(400, "Perfil inválido", "INVALID_ROLE")
        const role = await Role.findById(input.defaultRoleId).select({ ativo: 1, permissoes: 1 }).lean<IRole>()
        if (!role || !eligible(role)) throw new DomainError(400, "Escolha um perfil ativo e sem acesso total", "INVALID_ROLE")
    }
    const before = await readDoc()
    const next = (before?.version ?? 0) + 1
    const $set = { defaultRoleId: input.defaultRoleId ? new Types.ObjectId(input.defaultRoleId) : null, version: next, updatedBy: actorId, updatedAt: new Date() }
    const result = before
        ? await AuthSettings.updateOne({ _id: AUTH_SETTINGS_ID, version: input.version }, { $set })
        : await AuthSettings.updateOne({ _id: AUTH_SETTINGS_ID }, { $setOnInsert: $set }, { upsert: true })
    if ((before ? result.matchedCount : result.upsertedCount) === 0) throw new DomainError(409, "O perfil padrão foi alterado por outra pessoa. Recarregue e tente de novo.", "VERSION_CONFLICT")
    await recordAudit({ userId: actorId, entidade: "ConfiguracaoCadastro", entidadeId: AUTH_SETTINGS_ID, acao: "ATUALIZAR", antes: { defaultRoleId: before?.defaultRoleId ? String(before.defaultRoleId) : null }, depois: { defaultRoleId: input.defaultRoleId } })
    return { defaultRoleId: input.defaultRoleId, version: next }
}
