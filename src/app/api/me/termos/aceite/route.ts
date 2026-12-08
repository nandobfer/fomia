import { legalAcceptSchema } from "@nandobfer/integracoes/termos"
import { ok } from "@/lib/api/responses"
import { parseBody } from "@/lib/api/route"
import { withAuthRoute } from "@/lib/auth/route"
import { acceptLegal } from "@/features/legal/server/service"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

/** POST /api/me/termos/aceite — `{ versao }`: aceita só a versão vigente (409 `LEGAL_VERSION_OUTDATED`). */
export const POST = withAuthRoute(
    async ({ req, auth }) => {
        const body = await parseBody(req, legalAcceptSchema)
        if (!body.ok) return body.response
        return ok(await acceptLegal(body.data.versao, auth.userId))
    },
    { allowPendingTerms: true },
)
