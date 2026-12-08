import { APP_HOME_PATH } from "./paths"

/** Módulo PURO (roda no proxy, no servidor e no navegador). */

const AUTH_PAGES = ["/sign-in", "/sign-up"]

/**
 * Destino depois de entrar: só caminhos RELATIVOS da própria aplicação (contra redirecionamento aberto).
 * Externo, protocolo relativo (`//host`), vazio, a raiz (`/`, página pública) ou a própria tela de entrada/cadastro →
 * `/inicio`.
 */
export function safeCallbackUrl(raw: string | null | undefined): string {
    const value = raw?.trim() ?? ""
    if (!value.startsWith("/") || value.startsWith("//") || value.startsWith("/\\")) return APP_HOME_PATH
    const path = value.split(/[?#]/)[0]!
    // A raiz é a página pública de apresentação: quem entra vai ao início do app.
    if (path === "/" || AUTH_PAGES.some((page) => path === page || path.startsWith(`${page}/`))) return APP_HOME_PATH
    return value
}

/** `/sign-in` ou `/sign-up` levando o destino (`?callbackUrl=`) quando ele não é o início do app. */
export function authPageHref(page: "/sign-in" | "/sign-up", callbackUrl: string | null | undefined): string {
    const target = safeCallbackUrl(callbackUrl)
    return target === APP_HOME_PATH ? page : `${page}?callbackUrl=${encodeURIComponent(target)}`
}
