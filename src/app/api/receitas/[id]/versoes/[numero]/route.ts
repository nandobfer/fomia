import { ok } from "@/lib/api/responses"
import { withAuthRoute } from "@/lib/auth/route"
import { versionNumber } from "@/features/receitas/server/dto"
import { getRecipeVersion } from "@/features/receitas/server/recipes"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

/** GET /api/receitas/{id}/versoes/{numero} — uma versão anterior (somente leitura). */
export const GET = withAuthRoute<{ id: string; numero: string }>(async ({ params, auth }) => ok(await getRecipeVersion(auth.userId, params.id, versionNumber(params.numero))), { permission: "recipes.use" })
