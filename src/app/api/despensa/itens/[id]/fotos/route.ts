import { fail, ok } from "@/lib/api/responses"
import { withAuthRoute } from "@/lib/auth/route"
import { addPantryItemPhoto } from "@/features/despensa/server/items"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

/**
 * POST /api/despensa/itens/{id}/fotos — multipart com UMA foto (`foto`), mesma triagem do envio. A foto vira a capa do
 * item (as anteriores ficam guardadas). Item de outra pessoa: 404.
 */
export const POST = withAuthRoute<{ id: string }>(
    async ({ req, params, auth }) => {
        let form: FormData
        try {
            form = await req.formData()
        } catch {
            return fail(400, "Envie a foto como formulário (multipart).", "INVALID_FORM")
        }
        const file = form.get("foto")
        if (!(file instanceof File)) return fail(400, "Escolha uma foto.", "PHOTO_MISSING")
        return ok(await addPantryItemPhoto(auth.userId, params.id, file))
    },
    { permission: "pantry.use" },
)
