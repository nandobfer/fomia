import { ok } from "@/lib/api/responses"
import { withAuthRoute } from "@/lib/auth/route"
import { pantryAgentAvailability } from "@/features/despensa/server/agent-settings"
import type { PantryAgentAvailabilityDto } from "@/features/despensa/types"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

/** GET /api/despensa/agente/disponibilidade — o envio pode ser lido agora? (a tela tem o próprio texto). */
export const GET = withAuthRoute(async () => ok<PantryAgentAvailabilityDto>({ disponivel: (await pantryAgentAvailability()).available }), { permission: "pantry.use" })
