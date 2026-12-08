import { ok } from "@/lib/api/responses"
import { parseBody } from "@/lib/api/route"
import { withAuthRoute } from "@/lib/auth/route"
import { userUpdateSchema } from "@/features/users/schemas"
import { updateUser } from "@/features/users/server/service"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

/** PATCH /api/users/{id} — nome, perfis e ativa/desativada (`users.edit`). */
export const PATCH = withAuthRoute<{ id: string }>(
    async ({ req, params, auth }) => {
        const body = await parseBody(req, userUpdateSchema)
        if (!body.ok) return body.response
        return ok(await updateUser(params.id, body.data, auth.userId))
    },
    { permission: "users.edit" },
)
