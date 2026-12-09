import { ok } from "@/lib/api/responses"
import { withAuthRoute } from "@/lib/auth/route"
import { listPantryCategories } from "@/features/despensa/server/items"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

/** GET /api/despensa/categorias — categorias já usadas pela pessoa (sugestões e filtro). */
export const GET = withAuthRoute(async ({ auth }) => ok(await listPantryCategories(auth.userId)), { permission: "pantry.use" })
