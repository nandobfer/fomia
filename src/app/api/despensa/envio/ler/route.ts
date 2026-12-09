import { ok } from "@/lib/api/responses"
import { parseBody } from "@/lib/api/route"
import { withAuthRoute } from "@/lib/auth/route"
import { readSubmissionSchema } from "@/features/despensa/schemas"
import { startSubmissionReading } from "@/features/despensa/server/submissions"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

/**
 * POST /api/despensa/envio/ler — `{ texto, id, revisao }`: grava o texto e pede a leitura do envio que a tela mostrava
 * (202; o resultado chega pelo Pusher). Envio trocado ou mudado em outra aba: 409.
 */
export const POST = withAuthRoute(
    async ({ req, auth }) => {
        const body = await parseBody(req, readSubmissionSchema)
        if (!body.ok) return body.response
        const { texto, id, revisao } = body.data
        const shown = id && revisao !== null ? { id, revisao } : null
        return ok(await startSubmissionReading(auth.userId, texto, shown), { status: 202 })
    },
    { permission: "pantry.use" },
)
