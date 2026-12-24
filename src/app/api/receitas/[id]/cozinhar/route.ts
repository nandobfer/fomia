import { ok } from "@/lib/api/responses"
import { parseBody } from "@/lib/api/route"
import { withAuthRoute } from "@/lib/auth/route"
import { measureOperation } from "@/lib/observability/operations"
import { cookSchema } from "@/features/receitas/schemas"
import { cookRecipe, getCookReview } from "@/features/receitas/server/cooking"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

/** GET /api/receitas/{id}/cozinhar — a conferência do "Cozinhei" (itens da despensa e o desconto sugerido). */
export const GET = withAuthRoute<{ id: string }>(async ({ params, auth }) => ok(await getCookReview(auth.userId, params.id)), { permission: "recipes.use" })

/** POST /api/receitas/{id}/cozinhar — `{ itens: [{ itemId, versao, desconto }] }`: desconta e conta mais uma vez. Item alterado: 409. */
export const POST = withAuthRoute<{ id: string }>(
    async ({ req, params, auth }) => {
        const body = await parseBody(req, cookSchema)
        if (!body.ok) return body.response
        return ok(await measureOperation("recipe_cook", () => cookRecipe(auth.userId, params.id, body.data)))
    },
    { permission: "recipes.use" },
)
