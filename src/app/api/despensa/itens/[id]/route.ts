import { ok } from "@/lib/api/responses"
import { parseBody } from "@/lib/api/route"
import { withAuthRoute } from "@/lib/auth/route"
import { adjustQuantitySchema } from "@/features/despensa/schemas"
import { adjustPantryQuantity, removePantryItem } from "@/features/despensa/server/items"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

/** PATCH /api/despensa/itens/{id} — ajusta a quantidade de embalagens (`{ quantidadeEmbalagens }`, zero = em falta; payload antigo: 409). Item de outra pessoa: 404. */
export const PATCH = withAuthRoute<{ id: string }>(
    async ({ req, params, auth }) => {
        const body = await parseBody(req, adjustQuantitySchema)
        if (!body.ok) return body.response
        return ok(await adjustPantryQuantity(auth.userId, params.id, body.data))
    },
    { permission: "pantry.use" },
)

/** DELETE /api/despensa/itens/{id} — remove o item e as fotos dele. Item de outra pessoa: 404. */
export const DELETE = withAuthRoute<{ id: string }>(
    async ({ params, auth }) => {
        await removePantryItem(auth.userId, params.id)
        return ok({ id: params.id })
    },
    { permission: "pantry.use" },
)
