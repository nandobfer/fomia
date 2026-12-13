import { ok } from "@/lib/api/responses"
import { withAuthRoute } from "@/lib/auth/route"
import { retryRecipeGeneration } from "@/features/receitas/server/generations"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

/** POST /api/receitas/geracoes/{id}/tentar — refaz o mesmo pedido que falhou (202). Outra em andamento: 409. */
export const POST = withAuthRoute<{ id: string }>(async ({ params, auth }) => ok(await retryRecipeGeneration(auth.userId, params.id), { status: 202 }), { permission: "recipes.use" })
