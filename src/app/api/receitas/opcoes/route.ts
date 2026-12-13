import { ok } from "@/lib/api/responses"
import { withAuthRoute } from "@/lib/auth/route"
import { getRecipeOptions } from "@/features/receitas/server/preferences"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

/** GET /api/receitas/opcoes — restrições da lista do admin, a última escolha da pessoa e a disponibilidade do chef. */
export const GET = withAuthRoute(async ({ auth }) => ok(await getRecipeOptions(auth.userId)), { permission: "recipes.use" })
