import { defineCatalog, defineScopes, WILDCARD, type LeafKeysOf, type PermissionBranchDef } from "@nandobfer/perfix"

/**
 * Catálogo de permissões do app (Perfix, módulo PURO: servidor e navegador). Cada módulo novo do app acrescenta um
 * ramo aqui; a autoridade é sempre a guarda do servidor (`requirePermission`), a da tela é só experiência.
 *
 * `viewKey` do ramo é exigida por qualquer outra folha dele (marcar "Editar" marca "Visualizar").
 */
const TREE = [
    {
        id: "despensa",
        label: "Despensa",
        viewKey: "pantry.use",
        children: [{ key: "pantry.use", label: "Usar a minha despensa" }],
    },
    {
        id: "receitas",
        label: "Receitas",
        viewKey: "recipes.use",
        children: [{ key: "recipes.use", label: "Usar as minhas receitas" }],
    },
    {
        id: "usuarios",
        label: "Usuários",
        viewKey: "users.view",
        children: [
            { key: "users.view", label: "Visualizar" },
            { key: "users.edit", label: "Criar, editar e desativar", sensitive: true },
        ],
    },
    {
        id: "perfis",
        label: "Perfis de acesso",
        viewKey: "roles.view",
        children: [
            { key: "roles.view", label: "Visualizar" },
            { key: "roles.edit", label: "Criar e editar perfis", sensitive: true },
        ],
    },
    {
        id: "integracoes",
        label: "Integrações",
        viewKey: "integrations.view",
        children: [
            { key: "integrations.view", label: "Visualizar, testar e ver os logs" },
            { key: "integrations.edit", label: "Editar e revelar campos privados", sensitive: true },
            { key: "integrations.explore", label: "Explorar as APIs" },
            { key: "integrations.crons.run", label: "Rodar rotinas agora" },
        ],
    },
    {
        id: "auditoria",
        label: "Auditoria",
        viewKey: "audit.view",
        children: [{ key: "audit.view", label: "Visualizar" }],
    },
] as const satisfies readonly PermissionBranchDef[]

export const PERMISSION_TREE = TREE
export const permissionCatalog = defineCatalog(TREE)
export type PermissionKey = LeafKeysOf<typeof TREE>
export const ALL_PERMISSION_KEYS: readonly PermissionKey[] = permissionCatalog.keys as readonly PermissionKey[]

/** Escopos de dados do app (nenhum no bootstrap: declare aqui quando um módulo precisar restringir dados). */
export const permissionScopes = defineScopes({})

/** Perfis criados na primeira subida (migração `seed-roles`). O administrador tem o coringa e não é editável. */
export const ADMIN_ROLE_SLUG = "administrador"
export const MEMBER_ROLE_SLUG = "membro"

/** Permissão da despensa: entra por padrão em todos os perfis (seed do Membro e migração `grant-pantry-permission`). */
export const PANTRY_PERMISSION = "pantry.use" satisfies PermissionKey
/** Permissão das receitas: perfis com a despensa recebem uma vez (migração `grant-recipes-permission`) e o Membro nasce com ela. */
export const RECIPES_PERMISSION = "recipes.use" satisfies PermissionKey
export { WILDCARD }
