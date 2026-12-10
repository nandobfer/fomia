import { NextResponse, type NextRequest } from "next/server"
import { isPwaIconVariant } from "@/lib/theme/pwa"
import { logger } from "@/lib/logger"
import { getThemeState } from "@/features/theme/server/state"
import { renderPwaIcon } from "@/features/theme/server/pwa-icon"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

/**
 * GET /api/tema/pwa-icon/{variante} — PÚBLICA (o celular baixa os ícones do manifest sem sessão): PNG do app instalado
 * (FOM-9) nas variantes `192`, `512`, `maskable-512` e `apple-180`, do ícone enviado no Tema ou do de fábrica. Com
 * `?v=` (a URL do manifest muda a cada envio, troca de cor e deploy), cache de um ano. O de fábrica no lugar de um envio
 * ilegível (Storage fora do ar) sai `no-store`: a mesma URL traz o enviado assim que ele voltar.
 */
export async function GET(req: NextRequest, { params }: { params: Promise<{ variant: string }> }) {
    const { variant } = await params
    if (!isPwaIconVariant(variant)) return NextResponse.json({ success: false, error: "Ícone desconhecido" }, { status: 404 })
    try {
        const { png, degraded } = await renderPwaIcon(variant, await getThemeState())
        const versioned = req.nextUrl.searchParams.has("v")
        return new NextResponse(new Uint8Array(png), {
            headers: {
                "Content-Type": "image/png",
                "Cache-Control": degraded ? "no-store" : versioned ? "public, max-age=31536000, immutable" : "public, max-age=300",
                "X-Content-Type-Options": "nosniff",
            },
        })
    } catch (error) {
        logger.error({ err: error instanceof Error ? error.message : error, variant }, "[theme] Falha ao gerar o ícone do app instalado")
        return NextResponse.json({ success: false, error: "Ícone indisponível" }, { status: 500 })
    }
}
