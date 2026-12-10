import { getThemeState } from "@/features/theme/server/state"
import { loadThemeLogoImages } from "@/features/theme/server/logo-image"
import { offlinePageHtml } from "@/features/pwa/offline-page"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

/**
 * GET /offline.html — página offline do app instalável (FOM-9), guardada pelo service worker na instalação. Pública
 * (`PUBLIC_ROUTE_PATTERNS` do proxy). Tema indisponível → o de fábrica (`getThemeState` nunca lança); logo
 * indisponível → o nome em texto.
 */
export async function GET() {
    const { primaria, versions } = await getThemeState()
    const logos = await loadThemeLogoImages(versions)
    return new Response(offlinePageHtml({ primaria, logos }), {
        headers: {
            "Content-Type": "text/html; charset=utf-8",
            "Cache-Control": "no-store",
            "X-Content-Type-Options": "nosniff",
        },
    })
}
