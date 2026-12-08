import { ok, validationError } from "@/lib/api/responses"
import { withAuthRoute } from "@/lib/auth/route"
import { auditQuerySchema } from "@/features/audit/schemas"
import { listAudit } from "@/features/audit/server/service"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

/** GET /api/audit — trilha de auditoria paginada por cursor (`audit.view`). */
export const GET = withAuthRoute(
    async ({ req }) => {
        const parsed = auditQuerySchema.safeParse(Object.fromEntries(req.nextUrl.searchParams))
        if (!parsed.success) return validationError(parsed.error)
        return ok(await listAudit(parsed.data))
    },
    { permission: "audit.view" },
)
