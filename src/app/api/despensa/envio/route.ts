import { ok } from "@/lib/api/responses"
import { withAuthRoute } from "@/lib/auth/route"
import { cancelSubmission, getOpenSubmission } from "@/features/despensa/server/submissions"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

/** GET /api/despensa/envio — envio aberto da pessoa (`null` sem envio). */
export const GET = withAuthRoute(async ({ auth }) => ok(await getOpenSubmission(auth.userId)), { permission: "pantry.use" })

/** DELETE /api/despensa/envio — cancela o envio (e a conferência): apaga as fotos e não grava nada. */
export const DELETE = withAuthRoute(
    async ({ auth }) => {
        await cancelSubmission(auth.userId)
        return ok(null)
    },
    { permission: "pantry.use" },
)
