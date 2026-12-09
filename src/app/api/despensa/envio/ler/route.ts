import { ok } from "@/lib/api/responses"
import { parseBody } from "@/lib/api/route"
import { withAuthRoute } from "@/lib/auth/route"
import { readSubmissionSchema } from "@/features/despensa/schemas"
import { startSubmissionReading } from "@/features/despensa/server/submissions"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

/** POST /api/despensa/envio/ler — grava o texto e pede a leitura ao Agente de Despensa (202; o resultado chega pelo Pusher). */
export const POST = withAuthRoute(
    async ({ req, auth }) => {
        const body = await parseBody(req, readSubmissionSchema)
        if (!body.ok) return body.response
        return ok(await startSubmissionReading(auth.userId, body.data.texto), { status: 202 })
    },
    { permission: "pantry.use" },
)
