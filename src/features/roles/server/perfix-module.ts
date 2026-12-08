import type { ScopeRegistry } from "@nandobfer/perfix"
import type { PerfixRoleDto } from "@nandobfer/integracoes/perfix"
import type { PerfixServerOptions } from "@nandobfer/integracoes/perfix/server"
import { DomainError } from "@/lib/api/route"
import { APP_USER_AGENT } from "@/lib/app"
import { dbConnect } from "@/lib/db"
import { Role, type IRole } from "@/lib/db/models/Role"
import { ADMIN_ROLE_SLUG, ALL_PERMISSION_KEYS, WILDCARD, permissionScopes } from "@/lib/permissions/catalog"
import { readSignupSettings, updateSignupSettings } from "@/features/auth/server/signup-settings"

/**
 * Injeções do app no módulo `@nandobfer/integracoes/perfix`: o catálogo de chaves (`src/lib/permissions/catalog.ts`),
 * os escopos, os perfis (globais: o app não tem grupos/empresas) e o perfil padrão de quem se cadastra sozinho.
 */

/** Escopos de dados do catálogo (lista vazia enquanto nenhum módulo restringe dados). */
const scopeRegistry: ScopeRegistry = permissionScopes

export function toPerfixRoleDto(role: IRole): PerfixRoleDto {
    return {
        id: String(role._id),
        nome: role.nome,
        slug: role.slug,
        cor: role.cor ?? null,
        ativo: role.ativo,
        posicao: role.posicao + 1,
        acessoTotal: role.permissoes.includes(WILDCARD),
        permissoes: role.permissoes.includes(WILDCARD) ? ALL_PERMISSION_KEYS.length : role.permissoes.length,
        escopos: role.escopos,
    }
}

async function listRoles(): Promise<PerfixRoleDto[]> {
    await dbConnect()
    const roles = await Role.find({}).sort({ posicao: 1 }).lean<IRole[]>()
    return roles.map(toPerfixRoleDto)
}

export const PERFIX_MODULE_OPTIONS: PerfixServerOptions = {
    permissionCount: () => ALL_PERMISSION_KEYS.length,
    scopes: () => scopeRegistry.names.map((name) => ({ name, label: scopeRegistry.defs[name]?.label ?? name, description: "", requires: null })),
    roles: listRoles,
    // Sem grupos com perfis próprios: os perfis são globais.
    groups: async () => [],
    groupRoles: async () => {
        throw new DomainError(404, "Não encontrado", "NOT_FOUND")
    },
    signupSettings: {
        read: readSignupSettings,
        update: (input, { actor }) => updateSignupSettings(input, actor.id),
    },
    isAdministrator: (role) => role.slug === ADMIN_ROLE_SLUG && role.ativo && role.acessoTotal,
    userAgent: APP_USER_AGENT,
}
