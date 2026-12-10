import { ok, validationError } from "@/lib/api/responses"
import { withAuthRoute } from "@/lib/auth/route"
import { listFiltersSchema } from "@/features/despensa/schemas"
import { listPantryItems } from "@/features/despensa/server/items"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

/**
 * GET /api/despensa/itens?busca=&categorias=a&categorias=b&codigo= — itens da própria pessoa, em ordem alfabética. Com
 * `codigo` (escaneador), só o item com esse código de barras (no máximo um; de outra conta, lista vazia).
 */
export const GET = withAuthRoute(
    async ({ req, auth }) => {
        const params = req.nextUrl.searchParams
        const parsed = listFiltersSchema.safeParse({ busca: params.get("busca") ?? "", categorias: params.getAll("categorias"), codigo: params.get("codigo") ?? "" })
        if (!parsed.success) return validationError(parsed.error)
        return ok(await listPantryItems(auth.userId, parsed.data))
    },
    { permission: "pantry.use" },
)
