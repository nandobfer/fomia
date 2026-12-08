import { handleWebhook } from "@/features/engramind/server/webhook"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

/**
 * POST /api/engramind/webhook — eventos do Engramind. Rota pública (fora da sessão), autenticada só pela assinatura
 * HMAC do segredo gravado na configuração automática; não é API para terceiros.
 */
export async function POST(request: Request): Promise<Response> {
    return handleWebhook(request)
}
