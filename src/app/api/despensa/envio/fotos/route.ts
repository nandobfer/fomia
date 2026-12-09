import { fail, ok } from "@/lib/api/responses"
import { withAuthRoute } from "@/lib/auth/route"
import { pantryPhotoKindSchema } from "@/features/despensa/schemas"
import { addSubmissionPhoto } from "@/features/despensa/server/submissions"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

/**
 * POST /api/despensa/envio/fotos — multipart com UMA foto (`foto`), o tipo (`tipo` = nota | embalagem) e, quando a tela
 * já tem um rascunho, o `envioId` dele (descartado: 409, sem criar outro).
 */
export const POST = withAuthRoute(
    async ({ req, auth }) => {
        let form: FormData
        try {
            form = await req.formData()
        } catch {
            return fail(400, "Envie a foto como formulário (multipart).", "INVALID_FORM")
        }
        const file = form.get("foto")
        const tipo = pantryPhotoKindSchema.safeParse(form.get("tipo"))
        if (!(file instanceof File)) return fail(400, "Escolha uma foto.", "PHOTO_MISSING")
        if (!tipo.success) return fail(400, "Tipo de foto inválido.", "VALIDATION_ERROR")
        const envioId = form.get("envioId")
        return ok(await addSubmissionPhoto(auth.userId, file, tipo.data, typeof envioId === "string" && envioId ? envioId : null))
    },
    { permission: "pantry.use" },
)
