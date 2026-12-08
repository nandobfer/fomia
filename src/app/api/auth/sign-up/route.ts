import { created } from "@/lib/api/responses"
import { parseBody, withRoute } from "@/lib/api/route"
import { signUpSchema } from "@/features/auth/schemas"
import { registerAccount } from "@/features/auth/server/accounts"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

/**
 * POST /api/auth/sign-up — autocadastro por e-mail e senha (pública). A primeira conta vira administradora; depois
 * dela, 409 `SIGNUP_UNAVAILABLE` sem perfil padrão ou sem termos publicados. A tela entra com a senha logo depois.
 */
export const POST = withRoute(async ({ req }) => {
    const body = await parseBody(req, signUpSchema)
    if (!body.ok) return body.response
    const user = await registerAccount(body.data)
    return created({ id: user.id })
})
