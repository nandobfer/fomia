import type { NextRequest } from "next/server"
import { appBuildId } from "@/lib/theme/pwa"
import { safePwaVersion, serviceWorkerSource } from "@/features/pwa/service-worker-source"

export const dynamic = "force-dynamic"

/**
 * GET /sw.js — service worker do app instalável (FOM-9). Público (`PUBLIC_ROUTE_PATTERNS` do proxy). A versão vem de
 * `?v=` (build + carimbo do tema, montada no layout raiz); sem ela, a do build. Nunca em cache: o navegador precisa
 * ver o arquivo novo a cada deploy.
 */
export function GET(req: NextRequest) {
    const version = safePwaVersion(req.nextUrl.searchParams.get("v"), safePwaVersion(appBuildId(), "dev"))
    return new Response(serviceWorkerSource(version), {
        headers: {
            "Content-Type": "application/javascript; charset=utf-8",
            "Cache-Control": "no-cache, no-store, must-revalidate",
            "X-Content-Type-Options": "nosniff",
        },
    })
}
