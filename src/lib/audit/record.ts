import { AuditLog, type AcaoAuditoria as AcaoAuditoriaTipo } from "@/lib/db/models/AuditLog"
import { loggerFor } from "@/lib/logger"

export interface RecordAuditInput {
    userId: string
    entidade: string
    entidadeId: string
    acao: AcaoAuditoriaTipo
    antes?: Record<string, unknown>
    depois?: Record<string, unknown>
    ipAddress?: string
    userAgent?: string
}

/**
 * Registra um evento de auditoria. Nunca lança: falha de auditoria é logada com Pino e não
 * derruba a operação já persistida.
 */
export async function recordAudit(input: RecordAuditInput): Promise<void> {
    try {
        await AuditLog.create({
            userId: input.userId,
            entidade: input.entidade,
            entidadeId: input.entidadeId,
            acao: input.acao,
            timestamp: new Date(),
            dadosAnteriores: input.antes,
            dadosNovos: input.depois,
            ipAddress: input.ipAddress,
            userAgent: input.userAgent,
        })
    } catch (error) {
        loggerFor({ userId: input.userId }).error(
            { err: error, entidade: input.entidade, entidadeId: input.entidadeId, acao: input.acao },
            "Falha ao gravar auditoria",
        )
    }
}

/** Ações de auditoria como objeto . */
export const AcaoAuditoria = {
    LOGIN: "LOGIN",
    LOGOUT: "LOGOUT",
    CRIAR: "CRIAR",
    ATUALIZAR: "ATUALIZAR",
    EXCLUIR: "EXCLUIR",
    MOVER: "MOVER",
    ATRIBUIR: "ATRIBUIR",
    APROVAR: "APROVAR",
    DEVOLVER: "DEVOLVER",
    ABORTAR: "ABORTAR",
    IMPORTAR: "IMPORTAR",
    OPT_OUT: "OPT_OUT",
    EXECUTAR: "EXECUTAR",
    REVELAR_SEGREDO: "REVELAR_SEGREDO",
    SALVAR_DESPENSA: "SALVAR_DESPENSA",
    AJUSTAR_QUANTIDADE_DESPENSA: "AJUSTAR_QUANTIDADE_DESPENSA",
    REMOVER_ITEM_DESPENSA: "REMOVER_ITEM_DESPENSA",
    MIGRAR_EMBALAGEM_DESPENSA: "MIGRAR_EMBALAGEM_DESPENSA",
    MESCLAR_CODIGO_DESPENSA: "MESCLAR_CODIGO_DESPENSA",
    ADICIONAR_EMBALAGENS_DESPENSA: "ADICIONAR_EMBALAGENS_DESPENSA",
    ADICIONAR_FOTO_DESPENSA: "ADICIONAR_FOTO_DESPENSA",
    REMOVER_FOTO_DESPENSA: "REMOVER_FOTO_DESPENSA",
    DEFINIR_CAPA_DESPENSA: "DEFINIR_CAPA_DESPENSA",
    ATUALIZAR_PRODUTO_DESPENSA: "ATUALIZAR_PRODUTO_DESPENSA",
    CONCLUIR_NOTA_DESPENSA: "CONCLUIR_NOTA_DESPENSA",
    GERAR_RECEITA: "GERAR_RECEITA",
    AJUSTAR_RECEITA: "AJUSTAR_RECEITA",
    RESTAURAR_VERSAO_RECEITA: "RESTAURAR_VERSAO_RECEITA",
    EXCLUIR_RECEITA: "EXCLUIR_RECEITA",
    AVALIAR_RECEITA: "AVALIAR_RECEITA",
    COZINHAR_RECEITA: "COZINHAR_RECEITA",
} as const satisfies Record<string, AcaoAuditoriaTipo>
