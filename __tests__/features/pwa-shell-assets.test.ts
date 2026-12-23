import { afterEach, describe, expect, it } from "vitest"
import { mkdtemp, mkdir, rm, writeFile } from "fs/promises"
import os from "os"
import path from "path"
import { clearShellAssets, extractStaticFiles, loadShellAssets, readManifest } from "@/features/pwa/server/shell-assets"

/**
 * Lista dos arquivos do build da casca autenticada (FOM-9): lida dos manifests de cliente do `next build`, para o
 * service worker pr\u00e9-carregar a \u00e1rea logada mesmo instalado sem sess\u00e3o. S\u00f3 caminhos `static/\u2026`.
 */

const manifest = (route: string, files: string[]) =>
    `globalThis.__RSC_MANIFEST=(globalThis.__RSC_MANIFEST||{});globalThis.__RSC_MANIFEST[${JSON.stringify(route)}]=${JSON.stringify({
        moduleLoading: { prefix: "/_next/" },
        clientModules: { "/app/src/x.tsx": { id: 1, name: "*", chunks: [123, files[0]], async: false } },
        entryCSSFiles: { "/app/src/app/(app)/layout": [{ inlined: false, path: files[1] }] },
        entryJSFiles: { "/app/src/app/(app)/layout": [files[2]] },
    })};`

let root: string | null = null
afterEach(async () => {
    clearShellAssets()
    if (root) await rm(root, { recursive: true, force: true })
    root = null
})

describe("arquivos da casca autenticada", () => {
    it("extrai s\u00f3 caminhos static/{chunks,css,media}, sem repetir", () => {
        const source = '"static/chunks/a.js" "static/css/b.css" "static/media/c.woff2" "static/chunks/a.js" "/api/x" "server/app/y.js"'
        expect(extractStaticFiles(source)).toEqual(["static/chunks/a.js", "static/css/b.css", "static/media/c.woff2"])
    })

    it("l\u00ea os manifests de /inicio e /minha-despensa do build; sem build, lista vazia", async () => {
        root = await mkdtemp(path.join(os.tmpdir(), "fomia-shell-"))
        const inicio = path.join(root, ".next", "server", "app", "(app)", "inicio")
        const despensa = path.join(root, ".next", "server", "app", "(app)", "minha-despensa")
        await mkdir(inicio, { recursive: true })
        await mkdir(despensa, { recursive: true })
        await writeFile(path.join(inicio, "page_client-reference-manifest.js"), manifest("/(app)/inicio/page", ["static/chunks/app/(app)/inicio/page-1.js", "static/css/app.css", "static/chunks/app/(app)/layout-2.js"]))
        await writeFile(path.join(despensa, "page_client-reference-manifest.js"), manifest("/(app)/minha-despensa/page", ["static/chunks/despensa-3.js", "static/css/app.css", "static/chunks/app/(app)/layout-2.js"]))
        expect((await loadShellAssets(root, "/fomia")).sort()).toEqual(
            [
                "/fomia/_next/static/chunks/app/(app)/inicio/page-1.js",
                "/fomia/_next/static/chunks/app/(app)/layout-2.js",
                "/fomia/_next/static/chunks/despensa-3.js",
                "/fomia/_next/static/css/app.css",
            ].sort(),
        )
        clearShellAssets()
        expect(await loadShellAssets(path.join(root, "nada"), "")).toEqual([])
    })

    it("lê o manifest compactado do Turbopack, com os caminhos montados por concatenação", () => {
        const source = `(() => {
const p0 = "/_next/static/chunks/", p1 = "server/chunks/ssr/", p2 = "static/chunks/";
const s = [p0+"a.js",p1+"b.js",p2+"c.css",p2+"d.js"];
const m = {"clientModules":{"x":{"chunks":[s[0]]}},"ssrModuleMapping":{"1":[s[1]]},"entryCSSFiles":{"l":[{"path":s[2],"inlined":false}]},"entryJSFiles":{"l":[s[3],s[0]]}};
(globalThis.__RSC_MANIFEST ??= {})["/(app)/inicio/page"] = m;
})();`
        expect(extractStaticFiles(readManifest(source))).toEqual(["static/chunks/a.js", "static/chunks/c.css", "static/chunks/d.js"])
    })

    it("manifest ilegível não derruba a lista", () => {
        expect(readManifest("isto não é javascript {")).toBe("")
    })
})
