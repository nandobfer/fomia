import { NextResponse, type NextRequest } from "next/server"
import { getFileObject } from "@nandobfer/integracoes/storage-s3/server"
import { publicOriginOf } from "@/lib/api/public-origin"
import { logger } from "@/lib/logger"
import { isThemeAsset, THEME_ASSET_INFO, type ThemeAsset } from "@/lib/theme/assets"
import { getThemeAssetFile } from "@/features/theme/server/state"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

const fallbackUrl = (req: NextRequest, asset: ThemeAsset) => new URL(THEME_ASSET_INFO.find((item) => item.id === asset)!.fallback, publicOriginOf(req.headers, req.url))

/**
 * GET /api/tema/assets/{arquivo} — PÚBLICA (a tela de entrada e o favicon aparecem sem sessão): serve o arquivo de
 * marca enviado na integração Tema ou redireciona para o padrão de fábrica. Com `?v=` (a URL muda a cada envio), o
 * arquivo fica em cache por um ano.
 */
export async function GET(req: NextRequest, { params }: { params: Promise<{ asset: string }> }) {
    const { asset } = await params
    if (!isThemeAsset(asset)) return NextResponse.json({ success: false, error: "Arquivo de marca desconhecido" }, { status: 404 })
    try {
        const stored = await getThemeAssetFile(asset)
        if (!stored) return NextResponse.redirect(fallbackUrl(req, asset), 307)
        const file = await getFileObject(stored.key)
        const versioned = req.nextUrl.searchParams.has("v")
        return new NextResponse(file.body as BodyInit, {
            headers: {
                "Content-Type": stored.contentType,
                "Cache-Control": versioned ? "public, max-age=31536000, immutable" : "public, max-age=300",
                "X-Content-Type-Options": "nosniff",
                ...(stored.contentType === "image/svg+xml" ? { "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; sandbox" } : {}),
            },
        })
    } catch (error) {
        logger.warn({ err: error instanceof Error ? error.message : error, asset }, "[theme] Arquivo de marca indisponível; usando o de fábrica")
        return NextResponse.redirect(fallbackUrl(req, asset), 307)
    }
}
