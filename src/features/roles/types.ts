/** Perfil de acesso exibido em Administração › Perfis. */
export interface RoleDto {
    id: string
    nome: string
    slug: string
    descricao: string
    permissoes: string[]
    /** Coringa `*` (Administrador): tudo, não editável. */
    acessoTotal: boolean
    ativo: boolean
    sistema: boolean
    posicao: number
    /** Contas com este perfil. */
    usuarios: number
}
