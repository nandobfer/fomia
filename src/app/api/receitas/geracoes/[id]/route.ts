import { ok } from "@/lib/api/responses"
import { withAuthRoute } from "@/lib/auth/route"
import { discardRecipeGeneration } from "@/features/receitas/server/generations"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

/** DELETE /api/receitas/geracoes/{id} — descarta um pedido que falhou. De outra pessoa: 404. */
export const DELETE = withAuthRoute<{ id: string }>(
    async ({ params, auth }) => {
        await discardRecipeGeneration(auth.userId, params.id)
        return ok({ id: params.id })
    },
    { permission: "recipes.use" },
)
