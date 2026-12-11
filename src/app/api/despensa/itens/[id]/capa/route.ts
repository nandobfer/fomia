import { ok } from "@/lib/api/responses"
import { parseBody } from "@/lib/api/route"
import { withAuthRoute } from "@/lib/auth/route"
import { setCoverSchema } from "@/features/despensa/schemas"
import { setPantryCover } from "@/features/despensa/server/items"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

/**
 * PUT /api/despensa/itens/{id}/capa — `{ fotoId }`: escolhe a capa do item entre as fotos dele. Item de outra pessoa:
 * 404; foto que não está no item: 404 `PHOTO_NOT_FOUND`.
 */
export const PUT = withAuthRoute<{ id: string }>(
    async ({ req, params, auth }) => {
        const body = await parseBody(req, setCoverSchema)
        if (!body.ok) return body.response
        return ok(await setPantryCover(auth.userId, params.id, body.data.fotoId))
    },
    { permission: "pantry.use" },
)
