/**
 * Proxy de autenticação (antigo middleware) (Auth.js v5, sessão JWT).
 *
 * Toda rota fora de `PUBLIC_ROUTE_PATTERNS` exige sessão: página sem sessão vai para `/sign-in?callbackUrl=…` e
 * `/api/**` responde 401 em JSON. Quem já tem sessão e abre `/sign-in` ou `/sign-up` vai para o `callbackUrl` seguro
 * ou para `/inicio`. Aqui só se confere o JWT (`getToken`, sem banco): conta ativa, termos aceitos e
 * permissões são conferidos no servidor, nos layouts e nas rotas de API — nunca aqui.
 *
 * Rota pública por token para outros sistemas (`/api/v1/*`)? Documente em `src/features/public-api/openapi/spec.ts`.
 */
import { NextResponse, type NextRequest } from "next/server"
import { getToken } from "next-auth/jwt"
import { APP_HOME_PATH, SIGN_IN_PATH } from "@/lib/auth/paths"
import { safeCallbackUrl } from "@/lib/auth/callback-url"

export const PUBLIC_ROUTE_PATTERNS = [
    "/",
    "/termos",
    "/privacidade",
    "/sign-in(.*)",
    "/sign-up(.*)",
    "/api/auth/(.*)",
    "/api/health",
    "/api/tema/(.*)",
    "/api/routines/(.*)",
    "/api/engramind/webhook",
    "/api/v1/(.*)",
    "/api/openapi.json",
    "/api/docs",
    "/brand/(.*)",
    // Arquivos de bibliotecas abertas (WASM e modelos do MediaPipe, zxing): versionados e sem dado de ninguém. Sem sessão,
    // o 307 para o login herdaria o `Cache-Control: immutable` de `/vendor/mediapipe/*` e ficaria guardado por um ano.
    "/vendor/(.*)",
    // App instalável (FOM-9): o celular baixa manifest, service worker, página offline e a lista de arquivos da casca
    // sem sessão. Os ícones ficam em
    // `/api/tema/(.*)`.
    "/manifest.webmanifest",
    "/sw.js",
    "/offline.html",
    "/sw-shell.json",
] as const

const PUBLIC_ROUTES = PUBLIC_ROUTE_PATTERNS.map((pattern) => new RegExp(`^${pattern}$`))
const AUTH_PAGES = /^\/sign-(in|up)(\/.*)?$/

export function isPublicRoute(pathname: string): boolean {
    return PUBLIC_ROUTES.some((route) => route.test(pathname))
}

/** Há sessão válida? Tenta o cookie seguro (`__Secure-authjs.session-token`, HTTPS) e o comum. */
async function hasSession(req: NextRequest): Promise<boolean> {
    const secret = process.env.AUTH_SECRET
    if (!secret) return false
    for (const secureCookie of [true, false]) {
        const token = await getToken({ req, secret, secureCookie, cookieName: secureCookie ? "__Secure-authjs.session-token" : "authjs.session-token" })
        if (token && typeof token.id === "string") return true
    }
    return false
}

export default async function proxy(req: NextRequest) {
    const { pathname, search } = req.nextUrl
    const signedIn = await hasSession(req)

    if (AUTH_PAGES.test(pathname) && signedIn) return NextResponse.redirect(new URL(safeCallbackUrl(req.nextUrl.searchParams.get("callbackUrl")), req.url))
    if (isPublicRoute(pathname) || signedIn) return NextResponse.next()

    if (pathname.startsWith("/api/")) {
        return NextResponse.json({ success: false, error: "Não autenticado", code: "UNAUTHENTICATED" }, { status: 401 })
    }
    const signIn = new URL(SIGN_IN_PATH, req.url)
    if (pathname !== APP_HOME_PATH) signIn.searchParams.set("callbackUrl", `${pathname}${search}`)
    return NextResponse.redirect(signIn)
}

export const config = {
    // Tudo, menos os arquivos estáticos do Next e os ícones.
    matcher: ["/((?!_next/static|_next/image|favicon.ico|icon.png|apple-icon.png).*)"],
}
