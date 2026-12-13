import { ok } from "@/lib/api/responses"
import { parseBody } from "@/lib/api/route"
import { withAuthRoute } from "@/lib/auth/route"
import { chefAgentSettingsSchema } from "@/features/receitas/schemas"
import { getChefAgentSettingsDto, saveChefAgentSettings } from "@/features/receitas/server/agent-settings"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

/** GET /api/receitas/agente — configuração do Agente Chef (aba do hub "Agentes"), com a lista de restrições. */
export const GET = withAuthRoute(async () => ok(await getChefAgentSettingsDto()), { permission: "integrations.view" })

/** PUT /api/receitas/agente — grava a configuração (catálogo conferido, restrições validadas, auditoria `FeatureIA`). */
export const PUT = withAuthRoute(
    async ({ req, auth }) => {
        const body = await parseBody(req, chefAgentSettingsSchema)
        if (!body.ok) return body.response
        return ok(await saveChefAgentSettings(body.data, auth.userId))
    },
    { permission: "integrations.edit" },
)
