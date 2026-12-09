import { withAuthRoute } from "@/lib/auth/route"
import { pantryItemPhoto } from "@/features/despensa/server/items"
import { photoResponse } from "@/features/despensa/server/photo-response"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

/** GET /api/despensa/itens/{id}/fotos/{fotoId} — foto de um item da própria pessoa (404 para a de outra). */
export const GET = withAuthRoute<{ id: string; fotoId: string }>(async ({ params, auth }) => photoResponse(await pantryItemPhoto(auth.userId, params.id, params.fotoId)), { permission: "pantry.use" })
