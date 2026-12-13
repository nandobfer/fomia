import { ok } from "@/lib/api/responses"
import { withAuthRoute } from "@/lib/auth/route"
import { deleteRecipe, getRecipe } from "@/features/receitas/server/recipes"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

/** GET /api/receitas/{id} — a receita (versão atual, versões e o ajuste em andamento ou com falha). De outra pessoa: 404. */
export const GET = withAuthRoute<{ id: string }>(async ({ params, auth }) => ok(await getRecipe(auth.userId, params.id)), { permission: "recipes.use" })

/** DELETE /api/receitas/{id} — exclui a receita, as versões e a nota. */
export const DELETE = withAuthRoute<{ id: string }>(
    async ({ params, auth }) => {
        await deleteRecipe(auth.userId, params.id)
        return ok({ id: params.id })
    },
    { permission: "recipes.use" },
)
