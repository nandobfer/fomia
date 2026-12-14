import { Role } from "@/lib/db/models/Role"
import { ADMIN_ROLE_SLUG, MEMBER_ROLE_SLUG, PANTRY_PERMISSION, RECIPES_PERMISSION, WILDCARD } from "@/lib/permissions/catalog"

/**
 * Perfis iniciais (só cria o que falta; nunca altera um perfil existente):
 * - Administrador: coringa `*` (tudo, inclusive o que o catálogo ganhar depois), topo da hierarquia, não editável;
 * - Membro: sem permissões administrativas (área logada, a despensa e as receitas), candidato a perfil padrão do cadastro.
 */
export async function seedRoles(): Promise<void> {
    await Role.updateOne(
        { slug: ADMIN_ROLE_SLUG },
        { $setOnInsert: { nome: "Administrador", slug: ADMIN_ROLE_SLUG, descricao: "Acesso total ao app", permissoes: [WILDCARD], escopos: [], posicao: 0, ativo: true, sistema: true } },
        { upsert: true },
    )
    await Role.updateOne(
        { slug: MEMBER_ROLE_SLUG },
        { $setOnInsert: { nome: "Membro", slug: MEMBER_ROLE_SLUG, descricao: "Acesso à área logada, sem administração", permissoes: [PANTRY_PERMISSION, RECIPES_PERMISSION], escopos: [], posicao: 1, ativo: true, sistema: true } },
        { upsert: true },
    )
}
