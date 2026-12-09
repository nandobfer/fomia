import { ok, validationError } from "@/lib/api/responses"
import { withAuthRoute } from "@/lib/auth/route"
import { listFiltersSchema } from "@/features/despensa/schemas"
import { listPantryItems } from "@/features/despensa/server/items"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

/** GET /api/despensa/itens?busca=&categorias=a&categorias=b — itens da própria pessoa, em ordem alfabética. */
export const GET = withAuthRoute(
    async ({ req, auth }) => {
        const params = req.nextUrl.searchParams
        const parsed = listFiltersSchema.safeParse({ busca: params.get("busca") ?? "", categorias: params.getAll("categorias") })
        if (!parsed.success) return validationError(parsed.error)
        return ok(await listPantryItems(auth.userId, parsed.data))
    },
    { permission: "pantry.use" },
)
