/** Conta de acesso exibida em Administração › Usuários (sem senha nem tokens). */
export interface UserDto {
    id: string
    nome: string
    email: string
    roleIds: string[]
    ativo: boolean
    /** Entra também com o Google. */
    google: boolean
    ultimoAcesso: string | null
    createdAt: string
}
