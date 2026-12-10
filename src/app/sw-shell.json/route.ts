import { loadShellAssets } from "@/features/pwa/server/shell-assets"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

/**
 * GET /sw-shell.json — PÚBLICA: arquivos públicos do build (`/_next/static/…`) da casca autenticada, lidos pelo service
 * worker na instalação para pré-carregar a área logada mesmo sem sessão (FOM-9). Sem dado da pessoa.
 */
export async function GET() {
    return Response.json(
        { assets: await loadShellAssets() },
        { headers: { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" } },
    )
}
