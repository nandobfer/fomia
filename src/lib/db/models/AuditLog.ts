import mongoose, { Schema, type Model } from "mongoose"

/**
 * Trilha de auditoria (coleção capped).
 *
 * `userId` é o `_id` da conta que fez a ação
 * ou `system` para rotinas e migrações.
 */

export const ACOES_AUDITORIA = [
    "LOGIN",
    "LOGOUT",
    "CRIAR",
    "ATUALIZAR",
    "EXCLUIR",
    "MOVER",
    "ATRIBUIR",
    "APROVAR",
    "DEVOLVER",
    "ABORTAR",
    "IMPORTAR",
    "OPT_OUT",
    "EXECUTAR",
    // Campo privado revelado pelo "Visualizar" da Central de Integrações (`@nandobfer/integracoes` ≥ 0.6.0).
    "REVELAR_SEGREDO",
    // Minha despensa: conferência salva, quantidade ajustada e item removido.
    "SALVAR_DESPENSA",
    "AJUSTAR_QUANTIDADE_DESPENSA",
    "REMOVER_ITEM_DESPENSA",
    "MIGRAR_EMBALAGEM_DESPENSA",
    "MESCLAR_CODIGO_DESPENSA",
    // Escaneador (até a FOM-10, mantido para os registros antigos): embalagens somadas a um item já cadastrado.
    "ADICIONAR_EMBALAGENS_DESPENSA",
    // Painel do item: foto nova (capa), foto removida e capa escolhida na galeria.
    "ADICIONAR_FOTO_DESPENSA",
    "REMOVER_FOTO_DESPENSA",
    "DEFINIR_CAPA_DESPENSA",
    // "Adicionar produto" gravado direto num produto já cadastrado e depara da nota concluído.
    "ATUALIZAR_PRODUTO_DESPENSA",
    "CONCLUIR_NOTA_DESPENSA",
    // Receitas: gerada e ajustada pelo Agente Chef, versão restaurada, excluída, avaliada e cozinhada (desconto na despensa).
    "GERAR_RECEITA",
    "AJUSTAR_RECEITA",
    "RESTAURAR_VERSAO_RECEITA",
    "EXCLUIR_RECEITA",
    "AVALIAR_RECEITA",
    "COZINHAR_RECEITA",
] as const

export type AcaoAuditoria = (typeof ACOES_AUDITORIA)[number]

export interface IAuditLog {
    userId: string
    entidade: string
    entidadeId: string
    acao: AcaoAuditoria
    timestamp: Date
    dadosAnteriores?: Record<string, unknown>
    dadosNovos?: Record<string, unknown>
    ipAddress?: string
    userAgent?: string
}

const AuditLogSchema = new Schema<IAuditLog>(
    {
        userId: { type: String, required: true },
        entidade: { type: String, required: true },
        entidadeId: { type: String, required: true },
        acao: { type: String, enum: ACOES_AUDITORIA, required: true },
        timestamp: { type: Date, default: Date.now },
        dadosAnteriores: { type: Schema.Types.Mixed },
        dadosNovos: { type: Schema.Types.Mixed },
        ipAddress: { type: String },
        userAgent: { type: String },
    },
    {
        capped: { size: 100 * 1024 * 1024, max: 500_000 },
        timestamps: false,
        collection: "audit_logs",
    },
)

AuditLogSchema.index({ timestamp: -1 })
/** Ordem e cursor da listagem (`listAudit`): `timestamp` com o `_id` de desempate, entregue pelo índice sem ordenar em memória. */
AuditLogSchema.index({ timestamp: -1, _id: -1 }, { name: "audit_logs_timestamp_id" })
AuditLogSchema.index({ entidade: 1, entidadeId: 1, timestamp: -1 })
AuditLogSchema.index({ userId: 1, timestamp: -1 })

export const AuditLog: Model<IAuditLog> =
    (mongoose.models.AuditLog as Model<IAuditLog>) || mongoose.model<IAuditLog>("AuditLog", AuditLogSchema)
