import { ok, validationError } from "@/lib/api/responses"
import { withAuthRoute } from "@/lib/auth/route"
import { submissionRefSchema } from "@/features/despensa/schemas"
import { discardScannedProduct } from "@/features/despensa/server/submissions"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

/**
 * DELETE /api/despensa/envio/escaneado?id=&revisao= — descarta só as fotos do produto escaneado (rascunho ou erro), sem
 * tocar no resto do envio. Envio trocado, mudado ou já em leitura/conferência: 409.
 */
export const DELETE = withAuthRoute(
    async ({ req, auth }) => {
        const params = req.nextUrl.searchParams
        const parsed = submissionRefSchema.safeParse({ id: params.get("id") ?? "", revisao: Number(params.get("revisao") ?? Number.NaN) })
        if (!parsed.success) return validationError(parsed.error)
        return ok(await discardScannedProduct(auth.userId, parsed.data))
    },
    { permission: "pantry.use" },
)
