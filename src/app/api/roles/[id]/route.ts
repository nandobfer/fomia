import { ok } from "@/lib/api/responses"
import { parseBody } from "@/lib/api/route"
import { withAuthRoute } from "@/lib/auth/route"
import { roleInputSchema } from "@/features/roles/schemas"
import { deleteRole, updateRole } from "@/features/roles/server/service"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

/** PATCH /api/roles/{id} — edita nome, descrição, permissões e se está ativo (`roles.edit`). */
export const PATCH = withAuthRoute<{ id: string }>(
    async ({ req, params, auth }) => {
        const body = await parseBody(req, roleInputSchema)
        if (!body.ok) return body.response
        return ok(await updateRole(params.id, body.data, auth.userId))
    },
    { permission: "roles.edit" },
)

/** DELETE /api/roles/{id} — exclui um perfil sem contas nem uso como padrão do cadastro (`roles.edit`). */
export const DELETE = withAuthRoute<{ id: string }>(
    async ({ params, auth }) => {
        await deleteRole(params.id, auth.userId)
        return ok({ excluido: true })
    },
    { permission: "roles.edit" },
)
