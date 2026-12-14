import { ok } from "@/lib/api/responses"
import { parseBody } from "@/lib/api/route"
import { withAuthRoute } from "@/lib/auth/route"
import { recipeRequestSchema } from "@/features/receitas/schemas"
import { listRecipeGenerations, startRecipeGeneration } from "@/features/receitas/server/generations"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

/** GET /api/receitas/geracoes — pedidos ao chef da pessoa (em andamento ou que falharam). */
export const GET = withAuthRoute(async ({ auth }) => ok(await listRecipeGenerations(auth.userId)), { permission: "recipes.use" })

/** POST /api/receitas/geracoes — pede uma receita nova (202; o resultado chega pelo Pusher). Outra em andamento: 409. */
export const POST = withAuthRoute(
    async ({ req, auth }) => {
        const body = await parseBody(req, recipeRequestSchema)
        if (!body.ok) return body.response
        return ok(await startRecipeGeneration(auth.userId, body.data), { status: 202 })
    },
    { permission: "recipes.use" },
)
