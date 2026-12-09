import { ok } from "@/lib/api/responses"
import { withAuthRoute } from "@/lib/auth/route"
import { photoResponse } from "@/features/despensa/server/photo-response"
import { removeSubmissionPhoto, submissionPhoto } from "@/features/despensa/server/submissions"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

/** GET /api/despensa/envio/fotos/{fotoId} — foto do envio aberto da própria pessoa. */
export const GET = withAuthRoute<{ fotoId: string }>(async ({ params, auth }) => photoResponse(await submissionPhoto(auth.userId, params.fotoId)), { permission: "pantry.use" })

/** DELETE /api/despensa/envio/fotos/{fotoId} — tira a foto do envio (rascunho ou erro). */
export const DELETE = withAuthRoute<{ fotoId: string }>(async ({ params, auth }) => ok(await removeSubmissionPhoto(auth.userId, params.fotoId)), { permission: "pantry.use" })
