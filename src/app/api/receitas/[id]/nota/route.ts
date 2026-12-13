import { ok } from "@/lib/api/responses"
import { parseBody } from "@/lib/api/route"
import { withAuthRoute } from "@/lib/auth/route"
import { ratingSchema } from "@/features/receitas/schemas"
import { rateRecipe } from "@/features/receitas/server/recipes"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

/** PUT /api/receitas/{id}/nota — `{ nota: 1..5 }`: a avaliação da receita (uma por receita, alterável). */
export const PUT = withAuthRoute<{ id: string }>(
    async ({ req, params, auth }) => {
        const body = await parseBody(req, ratingSchema)
        if (!body.ok) return body.response
        return ok(await rateRecipe(auth.userId, params.id, body.data.nota))
    },
    { permission: "recipes.use" },
)
