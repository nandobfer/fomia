import { fail, ok } from "@/lib/api/responses"
import { withAuthRoute } from "@/lib/auth/route"
import { pantryPhotoKindSchema } from "@/features/despensa/schemas"
import { addSubmissionPhoto } from "@/features/despensa/server/submissions"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

/** Códigos lidos no aparelho: JSON com uma lista de textos (o serviço só guarda os aceitos). */
function parseCodes(value: FormDataEntryValue | null): string[] | null {
    if (value === null) return []
    if (typeof value !== "string") return null
    try {
        const parsed: unknown = JSON.parse(value)
        return Array.isArray(parsed) && parsed.length <= 20 && parsed.every((code) => typeof code === "string") ? parsed : null
    } catch {
        return null
    }
}

/**
 * POST /api/despensa/envio/fotos — multipart com UMA foto (`foto`), o tipo (`tipo` = nota | embalagem) e, quando a tela
 * já tem um rascunho, o `envioId` dele (descartado: 409, sem criar outro). Opcionais: `codigos` (JSON com os códigos de
 * barras lidos no aparelho) e `itemNota` (foto do produto novo daquele item da nota, no depara).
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
        const codigos = parseCodes(form.get("codigos"))
        if (!codigos) return fail(400, "Códigos de barras da foto inválidos.", "VALIDATION_ERROR")
        const envioId = form.get("envioId")
        const itemNota = form.get("itemNota")
        if (itemNota !== null && (typeof itemNota !== "string" || !itemNota || itemNota.length > 64)) return fail(400, "Item da nota inválido.", "VALIDATION_ERROR")
        return ok(await addSubmissionPhoto(auth.userId, file, tipo.data, typeof envioId === "string" && envioId ? envioId : null, { codigos, itemNota: itemNota ?? null }))
    },
    { permission: "pantry.use" },
)
