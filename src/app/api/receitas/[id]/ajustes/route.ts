import { ok } from "@/lib/api/responses"
import { parseBody } from "@/lib/api/route"
import { withAuthRoute } from "@/lib/auth/route"
import { adjustRequestSchema } from "@/features/receitas/schemas"
import { startRecipeAdjustment } from "@/features/receitas/server/generations"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

/** POST /api/receitas/{id}/ajustes — `{ texto, versaoAtual }`: pede um ajuste ao chef (202). Versão mudada ou outra geração em andamento: 409. */
export const POST = withAuthRoute<{ id: string }>(
    async ({ req, params, auth }) => {
        const body = await parseBody(req, adjustRequestSchema)
        if (!body.ok) return body.response
        return ok(await startRecipeAdjustment(auth.userId, params.id, body.data), { status: 202 })
    },
    { permission: "recipes.use" },
)
