import { aiAgentSettingsSchema } from "@nandobfer/integracoes/ia/agents"
import { ok } from "@/lib/api/responses"
import { parseBody } from "@/lib/api/route"
import { withAuthRoute } from "@/lib/auth/route"
import { getPantryAgentSettingsDto, savePantryAgentSettings } from "@/features/despensa/server/agent-settings"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

/** GET /api/despensa/agente — configuração do Agente de Despensa (aba do hub "Agentes"). */
export const GET = withAuthRoute(async () => ok(await getPantryAgentSettingsDto()), { permission: "integrations.view" })

/** PUT /api/despensa/agente — grava a configuração (catálogo conferido, auditoria `FeatureIA`). */
export const PUT = withAuthRoute(
    async ({ req, auth }) => {
        const body = await parseBody(req, aiAgentSettingsSchema)
        if (!body.ok) return body.response
        return ok(await savePantryAgentSettings(body.data, auth.userId))
    },
    { permission: "integrations.edit" },
)
