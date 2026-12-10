import { createHash } from "node:crypto"
import { Types, type ClientSession } from "mongoose"
import { AuditLog } from "@/lib/db/models/AuditLog"
import { PendingAudit, type IPendingAudit } from "@/lib/db/models/PendingAudit"

/**
 * Auditoria durável para mudanças feitas em transação (ex.: migrações de dados): `queueAudit` grava o evento com a
 * mudança (mesma `session`); `flushPendingAudits` publica em `audit_logs` e só então apaga a pendência. Diferente de
 * `recordAudit`, aqui a falha SOBE: quem chama (a migração no boot) não segue sem a auditoria.
 *
 * A publicação usa um `_id` derivado da chave (`auditIdOf`): duas instâncias publicando a mesma pendência, ou uma
 * retomada depois de publicar sem apagar a pendência, esbarram no índice de `_id` e nunca duplicam o evento. A colisão
 * só conta como sucesso depois de conferir que o registro existente é o mesmo evento (`dadosNovos.chaveAuditoria`).
 */
export type PendingAuditInput = Omit<IPendingAudit, "criadoEm">

const DUPLICATE_KEY = 11000

/** `_id` determinístico do evento em `audit_logs`: os 12 primeiros bytes do SHA-256 da chave. */
export const auditIdOf = (chave: string) => new Types.ObjectId(createHash("sha256").update(chave).digest().subarray(0, 12))

export async function queueAudit(input: PendingAuditInput, session: ClientSession): Promise<void> {
    await PendingAudit.updateOne({ chave: input.chave }, { $setOnInsert: { ...input, criadoEm: new Date() } }, { upsert: true, session })
}

async function publish(row: IPendingAudit): Promise<void> {
    const _id = auditIdOf(row.chave)
    try {
        await AuditLog.create({
            _id,
            userId: row.userId,
            entidade: row.entidade,
            entidadeId: row.entidadeId,
            acao: row.acao,
            timestamp: row.criadoEm,
            dadosAnteriores: row.antes,
            dadosNovos: { ...(row.depois ?? {}), chaveAuditoria: row.chave },
        })
    } catch (error) {
        if ((error as { code?: unknown } | null)?.code !== DUPLICATE_KEY) throw error
        const existing = await AuditLog.findOne({ _id }).lean<{ dadosNovos?: { chaveAuditoria?: unknown } }>()
        if (existing?.dadosNovos?.chaveAuditoria !== row.chave) throw new Error(`O id de auditoria ${String(_id)} já pertence a outro evento (chave ${row.chave})`, { cause: error })
    }
}

/** Publica as auditorias pendentes; devolve quantas saíram. Qualquer falha sobe (a pendência fica para a próxima). */
export async function flushPendingAudits(): Promise<number> {
    const pending = await PendingAudit.find({}).lean<IPendingAudit[]>()
    for (const row of pending) {
        await publish(row)
        await PendingAudit.deleteOne({ chave: row.chave })
    }
    return pending.length
}
