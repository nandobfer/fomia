import { ok } from "@/lib/api/responses"
import { withAuthRoute } from "@/lib/auth/route"
import { getSaveReceipt } from "@/features/despensa/server/product-save"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

/**
 * GET /api/despensa/envio/gravado?id= — a confirmação do "Adicionar produto" gravado direto daquele envio (o envio já
 * foi apagado): `{ id, status: "gravado", itemId, embalagens, fotosDescartadas }` ou `null` (sem confirmação ou de outra
 * pessoa). É o caminho da tela sem Pusher.
 */
export const GET = withAuthRoute(
    async ({ req, auth }) => ok(await getSaveReceipt(auth.userId, new URL(req.url).searchParams.get("id") ?? "")),
    { permission: "pantry.use" },
)
