import { queryToObject } from "@/lib/api/query"
import { ok, validationError } from "@/lib/api/responses"
import { withAuthRoute } from "@/lib/auth/route"
import { recipeListFiltersSchema } from "@/features/receitas/schemas"
import { listRecipes } from "@/features/receitas/server/recipes"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

/** GET /api/receitas?busca=&ordem=&nota=&restricoes=a&restricoes=b&pagina= — o livro de receitas da própria pessoa. */
export const GET = withAuthRoute(
    async ({ req, auth }) => {
        const parsed = recipeListFiltersSchema.safeParse(queryToObject(req.nextUrl.searchParams, ["restricoes"]))
        if (!parsed.success) return validationError(parsed.error)
        return ok(await listRecipes(auth.userId, parsed.data))
    },
    { permission: "recipes.use" },
)
