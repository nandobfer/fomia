import { ok } from "@/lib/api/responses"
import { parseBody } from "@/lib/api/route"
import { withAuthRoute } from "@/lib/auth/route"
import { addPackagesSchema } from "@/features/despensa/schemas"
import { addPantryPackages } from "@/features/despensa/server/items"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

/**
 * POST /api/despensa/itens/{id}/adicionar — `{ embalagens > 0, codigo }`: SOMA embalagens ao item (escaneador), sobre a
 * versão lida. Item de outra pessoa ou código que não é o do item: 404; soma não finita: 400; mudou 3 vezes: 409.
 */
export const POST = withAuthRoute<{ id: string }>(
    async ({ req, params, auth }) => {
        const body = await parseBody(req, addPackagesSchema)
        if (!body.ok) return body.response
        return ok(await addPantryPackages(auth.userId, params.id, body.data))
    },
    { permission: "pantry.use" },
)
