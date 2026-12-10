import { z } from "zod"

/** Filtros da auditoria (query string). */
export const auditQuerySchema = z.object({
    entidade: z.string().trim().max(60).optional(),
    acao: z.string().trim().max(30).optional(),
    userId: z.string().trim().max(40).optional(),
    /**
     * `<timestamp em ms>_<_id>` do último evento da página anterior (`encodeAuditCursor`). O formato antigo (só o `_id`,
     * de uma aba aberta antes da mudança) ainda é aceito e continua a sequência na ordem antiga, por `_id`.
     */
    cursor: z
        .string()
        .regex(/^(\d{1,15}_)?[a-f0-9]{24}$/i)
        .optional(),
    limit: z.coerce.number().int().min(1).max(100).default(50),
})
export type AuditQuery = z.infer<typeof auditQuerySchema>
