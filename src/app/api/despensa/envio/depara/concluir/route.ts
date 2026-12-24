import { ok } from "@/lib/api/responses"
import { parseBody } from "@/lib/api/route"
import { withAuthRoute } from "@/lib/auth/route"
import { measureOperation } from "@/lib/observability/operations"
import { concludeDeparaSchema } from "@/features/despensa/schemas"
import { concludeDepara } from "@/features/despensa/server/depara"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

/**
 * POST /api/despensa/envio/depara/concluir — `{ id, revisao, linhas: [{ chave, destino }] }`: grava o depara da nota
 * mostrado (vínculo, produto novo ou ignorar em cada item). Item indeciso: 400 `DEPARA_INCOMPLETE`; produto de outra
 * pessoa ou removido: 404; envio mudado: 409.
 */
export const POST = withAuthRoute(
    async ({ req, auth }) => {
        const body = await parseBody(req, concludeDeparaSchema)
        if (!body.ok) return body.response
        return ok(await measureOperation("receipt_save", () => concludeDepara(auth.userId, body.data)))
    },
    { permission: "pantry.use" },
)
