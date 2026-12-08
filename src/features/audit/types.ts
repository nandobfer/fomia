/** Linha da auditoria (Administração › Auditoria): quem, quando, o quê e os valores antes/depois (sem segredos). */
export interface AuditEntryDto {
    id: string
    timestamp: string
    userId: string
    /** Nome da conta (`null` para `system` ou conta excluída). */
    userName: string | null
    entidade: string
    entidadeId: string
    acao: string
    antes: Record<string, unknown> | null
    depois: Record<string, unknown> | null
}

export interface AuditPageDto {
    items: AuditEntryDto[]
    /** Cursor da próxima página (`null` no fim). */
    nextCursor: string | null
}
