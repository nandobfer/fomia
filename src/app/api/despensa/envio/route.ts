import { ok, validationError } from "@/lib/api/responses"
import { withAuthRoute } from "@/lib/auth/route"
import { submissionRefSchema } from "@/features/despensa/schemas"
import { cancelSubmission, getOpenSubmission, openSubmissionDraft } from "@/features/despensa/server/submissions"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

/** GET /api/despensa/envio — envio aberto da pessoa (`null` sem envio). */
export const GET = withAuthRoute(async ({ auth }) => ok(await getOpenSubmission(auth.userId)), { permission: "pantry.use" })

/** POST /api/despensa/envio — envio aberto ou um rascunho novo (a fila de fotos se prende a ele antes de subir). */
export const POST = withAuthRoute(async ({ auth }) => ok(await openSubmissionDraft(auth.userId)), { permission: "pantry.use" })

/**
 * DELETE /api/despensa/envio?id=&revisao= — cancela o envio que a tela mostrou (e a conferência): apaga as fotos e não
 * grava nada. Envio trocado ou mudado em outra aba: 409.
 */
export const DELETE = withAuthRoute(
    async ({ req, auth }) => {
        const params = req.nextUrl.searchParams
        const parsed = submissionRefSchema.safeParse({ id: params.get("id") ?? "", revisao: Number(params.get("revisao") ?? Number.NaN) })
        if (!parsed.success) return validationError(parsed.error)
        await cancelSubmission(auth.userId, parsed.data)
        return ok(null)
    },
    { permission: "pantry.use" },
)
