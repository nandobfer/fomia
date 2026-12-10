import { appBuildId, pwaVersionStamp } from "@/lib/theme/pwa"
import { safePwaVersion, serviceWorkerSource } from "@/features/pwa/service-worker-source"
import { getThemeState } from "@/features/theme/server/state"

export const dynamic = "force-dynamic"

/**
 * GET /sw.js — service worker do app instalável (FOM-9). Público (`PUBLIC_ROUTE_PATTERNS` do proxy). URL estável: a
 * versão (build corrente + carimbo do tema) é calculada aqui a cada pedido, então a checagem do navegador (ou o
 * `registration.update()` ao voltar ao app) recebe o script novo logo depois de um deploy. Nunca em cache.
 */
export async function GET() {
    const build = safePwaVersion(appBuildId(), "dev")
    const version = safePwaVersion(pwaVersionStamp(await getThemeState()), build)
    return new Response(serviceWorkerSource(version, undefined, build), {
        headers: {
            "Content-Type": "application/javascript; charset=utf-8",
            "Cache-Control": "no-cache, no-store, must-revalidate",
            "X-Content-Type-Options": "nosniff",
        },
    })
}
