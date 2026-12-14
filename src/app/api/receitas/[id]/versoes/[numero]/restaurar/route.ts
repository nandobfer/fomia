import { ok } from "@/lib/api/responses"
import { parseBody } from "@/lib/api/route"
import { withAuthRoute } from "@/lib/auth/route"
import { restoreVersionSchema } from "@/features/receitas/schemas"
import { versionNumber } from "@/features/receitas/server/dto"
import { restoreRecipeVersion } from "@/features/receitas/server/recipes"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

/** POST /api/receitas/{id}/versoes/{numero}/restaurar — `{ versaoAtual }`: cria uma versão nova com aquele conteúdo. Versão mudada: 409. */
export const POST = withAuthRoute<{ id: string; numero: string }>(
    async ({ req, params, auth }) => {
        const body = await parseBody(req, restoreVersionSchema)
        if (!body.ok) return body.response
        return ok(await restoreRecipeVersion(auth.userId, params.id, versionNumber(params.numero), body.data.versaoAtual))
    },
    { permission: "recipes.use" },
)
