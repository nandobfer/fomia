import { ok } from "@/lib/api/responses"
import { withAuthRoute } from "@/lib/auth/route"
import { pantryItemPhoto, removePantryItemPhoto } from "@/features/despensa/server/items"
import { photoResponse } from "@/features/despensa/server/photo-response"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

/** GET /api/despensa/itens/{id}/fotos/{fotoId} — foto de um item da própria pessoa (404 para a de outra). */
export const GET = withAuthRoute<{ id: string; fotoId: string }>(async ({ params, auth }) => photoResponse(await pantryItemPhoto(auth.userId, params.id, params.fotoId)), { permission: "pantry.use" })

/** DELETE /api/despensa/itens/{id}/fotos/{fotoId} — remove a foto do item (a próxima vira a capa). Item ou foto de outra pessoa: 404. */
export const DELETE = withAuthRoute<{ id: string; fotoId: string }>(async ({ params, auth }) => ok(await removePantryItemPhoto(auth.userId, params.id, params.fotoId)), { permission: "pantry.use" })
