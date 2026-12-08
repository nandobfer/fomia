import { z } from "zod"

/** Filtros da auditoria (query string). */
export const auditQuerySchema = z.object({
    entidade: z.string().trim().max(60).optional(),
    acao: z.string().trim().max(30).optional(),
    userId: z.string().trim().max(40).optional(),
    cursor: z.string().regex(/^[a-f0-9]{24}$/i).optional(),
    limit: z.coerce.number().int().min(1).max(100).default(50),
})
export type AuditQuery = z.infer<typeof auditQuerySchema>
