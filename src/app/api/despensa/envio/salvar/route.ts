import { ok } from "@/lib/api/responses"
import { parseBody } from "@/lib/api/route"
import { withAuthRoute } from "@/lib/auth/route"
import { measureOperation } from "@/lib/observability/operations"
import { saveReviewSchema } from "@/features/despensa/schemas"
import { saveSubmissionReview } from "@/features/despensa/server/submissions"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

/** POST /api/despensa/envio/salvar — `{ id, revisao, itens }`: grava a conferência mostrada (envio de texto ou de produto novo) com as regras de soma. */
export const POST = withAuthRoute(
    async ({ req, auth }) => {
        const body = await parseBody(req, saveReviewSchema)
        if (!body.ok) return body.response
        return ok(await measureOperation("pantry_save", () => saveSubmissionReview(auth.userId, body.data)))
    },
    { permission: "pantry.use" },
)
