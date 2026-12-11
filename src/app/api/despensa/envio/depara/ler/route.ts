import { ok } from "@/lib/api/responses"
import { parseBody } from "@/lib/api/route"
import { withAuthRoute } from "@/lib/auth/route"
import { deparaReadSchema } from "@/features/despensa/schemas"
import { startDeparaReading } from "@/features/despensa/server/depara"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

/**
 * POST /api/despensa/envio/depara/ler — `{ id, revisao, chave }`: pede a leitura das fotos do produto novo daquele item
 * da nota (202; o resultado chega pelo Pusher). Sem foto: 400 `DEPARA_PHOTO_REQUIRED`; envio mudado: 409.
 */
export const POST = withAuthRoute(
    async ({ req, auth }) => {
        const body = await parseBody(req, deparaReadSchema)
        if (!body.ok) return body.response
        return ok(await startDeparaReading(auth.userId, body.data), { status: 202 })
    },
    { permission: "pantry.use" },
)
