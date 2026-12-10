import type { ClientSession } from "mongoose"
import { AuditLog } from "@/lib/db/models/AuditLog"
import { PendingAudit, type IPendingAudit } from "@/lib/db/models/PendingAudit"

/**
 * Auditoria durável para mudanças feitas em transação (ex.: migrações de dados): `queueAudit` grava o evento com a
 * mudança (mesma `session`); `flushPendingAudits` publica em `audit_logs` e só então apaga a pendência. Diferente de
 * `recordAudit`, aqui a falha SOBE: quem chama (a migração no boot) não segue sem a auditoria.
 *
 * A chave vai em `dadosNovos.chaveAuditoria`: se a publicação entrou mas a pendência não saiu, a próxima tentativa
 * reconhece o evento e não o duplica.
 */
export type PendingAuditInput = Omit<IPendingAudit, "criadoEm">

export async function queueAudit(input: PendingAuditInput, session: ClientSession): Promise<void> {
    await PendingAudit.updateOne({ chave: input.chave }, { $setOnInsert: { ...input, criadoEm: new Date() } }, { upsert: true, session })
}

/** Publica as auditorias pendentes; devolve quantas saíram. Qualquer falha sobe (a pendência fica para a próxima). */
export async function flushPendingAudits(): Promise<number> {
    const pending = await PendingAudit.find({}).lean<IPendingAudit[]>()
    for (const row of pending) {
        const already = await AuditLog.exists({ entidade: row.entidade, entidadeId: row.entidadeId, acao: row.acao, "dadosNovos.chaveAuditoria": row.chave })
        if (!already) {
            await AuditLog.create({
                userId: row.userId,
                entidade: row.entidade,
                entidadeId: row.entidadeId,
                acao: row.acao,
                timestamp: row.criadoEm,
                dadosAnteriores: row.antes,
                dadosNovos: { ...(row.depois ?? {}), chaveAuditoria: row.chave },
            })
        }
        await PendingAudit.deleteOne({ chave: row.chave })
    }
    return pending.length
}
