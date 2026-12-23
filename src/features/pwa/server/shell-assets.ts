import { readFile } from "fs/promises"
import path from "path"
import vm from "vm"
import { BASE_PATH, withBasePath } from "@/lib/base-path"

/**
 * Arquivos públicos do build usados pela casca autenticada (FOM-9), para o service worker pré-carregar na instalação
 * mesmo sem sessão: lidos dos manifests de referências de cliente que o `next build` grava para cada rota
 * (`.next/server/app/<rota>/page_client-reference-manifest.js`, com os chunks JS e o CSS do layout e da página). Só
 * caminhos `static/{chunks,css,media}/…` saem daqui: nada de HTML, sessão ou dado. O manifest é um script do próprio build
 * e o Turbopack o grava compactado (caminhos montados por concatenação), por isso ele é executado, e não lido como texto. Sem build (dev) ou com manifest
 * ilegível, a lista fica vazia e a pré-carga segue com as páginas.
 */

/** Rotas da área logada cuja casca vai para o cache: o início do app (`start_url`) e a despensa. */
export const AUTHENTICATED_SHELL_ROUTES = ["(app)/inicio", "(app)/minha-despensa"] as const

const STATIC_FILE = /"(?:[^"\\\s]*\/_next\/)?(static\/(?:chunks|css|media)\/[^"\\\s]+)"/g

/** Caminhos `static/…` citados num manifest, sem repetir. */
export function extractStaticFiles(source: string): string[] {
    const files = new Set<string>()
    for (const match of source.matchAll(STATIC_FILE)) files.add(match[1]!)
    return [...files]
}

/** Conteúdo do manifest (`globalThis.__RSC_MANIFEST`) em JSON; vazio quando ele é ilegível. */
export function readManifest(source: string): string {
    try {
        return String(vm.runInNewContext(`${source}\n;JSON.stringify(globalThis.__RSC_MANIFEST ?? {})`, {}, { timeout: 1000 }))
    } catch {
        return ""
    }
}

const manifestPath = (root: string, route: string) => path.join(root, ".next", "server", "app", ...route.split("/"), "page_client-reference-manifest.js")

let memo: Promise<string[]> | null = null

/** Lista das URLs (`/_next/static/…`, com o subcaminho), lida uma vez por processo (o build não muda em execução). */
export function loadShellAssets(root = process.cwd(), basePath: string = BASE_PATH): Promise<string[]> {
    memo ??= Promise.all(AUTHENTICATED_SHELL_ROUTES.map((route) => readFile(manifestPath(root, route), "utf8").catch(() => ""))).then((sources) => {
        const files = new Set(sources.flatMap((source) => extractStaticFiles(readManifest(source))))
        return [...files].map((file) => withBasePath(`/_next/${file}`, basePath))
    })
    return memo
}

/** Esvazia a memória (testes). */
export const clearShellAssets = () => void (memo = null)
