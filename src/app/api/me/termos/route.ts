import { ok } from "@/lib/api/responses"
import { withAuthRoute } from "@/lib/auth/route"
import { getMyLegal } from "@/features/legal/server/service"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

/** GET /api/me/termos — versão vigente e o aceite da conta (tela de aceite obrigatório). */
export const GET = withAuthRoute(async ({ auth }) => ok(await getMyLegal(auth.userId)), { allowPendingTerms: true })
