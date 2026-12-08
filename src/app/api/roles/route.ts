import { created, ok } from "@/lib/api/responses"
import { DomainError, parseBody } from "@/lib/api/route"
import { can, FORBIDDEN_MESSAGE } from "@/lib/auth/context"
import { withAuthRoute } from "@/lib/auth/route"
import { roleInputSchema } from "@/features/roles/schemas"
import { createRole, listRoles } from "@/features/roles/server/service"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

/** GET /api/roles — perfis de acesso (`roles.view` ou `users.view`: a tela de usuários escolhe os perfis). */
export const GET = withAuthRoute(async ({ auth }) => {
    if (!can(auth, "roles.view") && !can(auth, "users.view")) throw new DomainError(403, FORBIDDEN_MESSAGE, "FORBIDDEN")
    return ok(await listRoles())
})

/** POST /api/roles — cria um perfil (`roles.edit`). */
export const POST = withAuthRoute(
    async ({ req, auth }) => {
        const body = await parseBody(req, roleInputSchema)
        if (!body.ok) return body.response
        return created(await createRole(body.data, auth.userId))
    },
    { permission: "roles.edit" },
)
