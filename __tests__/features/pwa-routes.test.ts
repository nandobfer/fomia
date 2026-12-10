import { beforeEach, describe, expect, it, vi } from "vitest"
import { NextRequest } from "next/server"
import sharp from "sharp"

/**
 * Rotas públicas do app instalável (FOM-9): manifest, service worker, página offline e ícones gerados do Tema. Tema e
 * Storage mockados; o sharp é o real (local, sem rede).
 */

const themeState = vi.fn()
const getThemeAssetFile = vi.fn()
vi.mock("@/features/theme/server/state", () => ({
    getThemeState: () => themeState(),
    getThemeAssetFile: (asset: string) => getThemeAssetFile(asset),
}))
const getFileObject = vi.fn()
vi.mock("@nandobfer/integracoes/storage-s3/server", () => ({ getFileObject: (key: string) => getFileObject(key) }))

const { default: manifest } = await import("@/app/manifest")
const { GET: serviceWorker } = await import("@/app/sw.js/route")
const { GET: offline } = await import("@/app/offline.html/route")
const { GET: icon } = await import("@/app/api/tema/pwa-icon/[variant]/route")
const { clearPwaIconMemo } = await import("@/features/theme/server/pwa-icon")
const { clearThemeLogoMemo } = await import("@/features/theme/server/logo-image")
const { offlinePageHtml, OFFLINE_MESSAGE, OFFLINE_RETRY, OFFLINE_TITLE } = await import("@/features/pwa/offline-page")

const FACTORY = { primaria: null, versions: {} }
const UPLOADED = { primaria: "#1c5d7a", versions: { icone: "2026-12-01T00:00:00.000Z" } }

const iconRequest = (variant: string, query = "?v=x") => icon(new NextRequest(`http://app.test/api/tema/pwa-icon/${variant}${query}`), { params: Promise.resolve({ variant }) })

async function pngSize(response: Response) {
    const meta = await sharp(Buffer.from(await response.arrayBuffer())).metadata()
    return [meta.format, meta.width, meta.height]
}

beforeEach(() => {
    themeState.mockReset().mockResolvedValue(FACTORY)
    getThemeAssetFile.mockReset().mockResolvedValue(null)
    getFileObject.mockReset()
    clearPwaIconMemo()
    clearThemeLogoMemo()
})

describe("manifest", () => {
    it("lê o Tema a cada pedido: trocar a cor muda as cores e as URLs dos ícones", async () => {
        const factory = await manifest()
        themeState.mockResolvedValue(UPLOADED)
        const uploaded = await manifest()
        expect(factory).toMatchObject({ name: "FomIA", display: "standalone", start_url: "/inicio" })
        expect(uploaded.theme_color).not.toBe(factory.theme_color)
        expect(uploaded.icons?.[0]?.src).not.toBe(factory.icons?.[0]?.src)
    })
})

describe("GET /sw.js", () => {
    it("nunca em cache, com a versão do ?v=", async () => {
        const response = serviceWorker(new NextRequest("http://app.test/sw.js?v=b9.k1"))
        expect(response.headers.get("cache-control")).toBe("no-cache, no-store, must-revalidate")
        expect(response.headers.get("content-type")).toContain("application/javascript")
        expect(await response.text()).toContain('"fomia-offline-b9.k1"')
    })

    it("versão inválida cai na do build", async () => {
        const text = await serviceWorker(new NextRequest("http://app.test/sw.js?v=%22%3Balert(1)")).text()
        expect(text).not.toContain("alert")
        expect(text).toContain('"fomia-offline-dev"')
    })
})

describe("GET /offline.html", () => {
    it("página autossuficiente em pt-BR, com os logos embutidos e recarga ao voltar a rede", async () => {
        const response = await offline()
        const html = await response.text()
        expect(response.headers.get("cache-control")).toBe("no-store")
        expect(html).toContain(OFFLINE_TITLE)
        expect(html).toContain(OFFLINE_MESSAGE)
        expect(html).toContain(OFFLINE_RETRY)
        expect(html).toContain('addEventListener("online"')
        // Os de fábrica são SVG com o nome em texto: embutidos como SVG (o navegador desenha a fonte).
        expect(html).toMatch(/class="logo logo-on-dark" src="data:image\/svg\+xml;base64,/)
        expect(html).toMatch(/class="logo logo-on-light" src="data:image\/svg\+xml;base64,/)
        // Nenhum asset de rede: a página abre sem conexão.
        expect(html).not.toMatch(/(src|href)="\//)
    })

    it("logo indisponível vira o nome em texto; valores fora do padrão não entram no HTML", () => {
        const html = offlinePageHtml({ primaria: "#1c5d7a", logos: { logo: "javascript:alert(1)", logoClaro: null } })
        expect(html).toContain('<p class="wordmark">FomIA</p>')
        expect(html).not.toContain("javascript:")
    })

    it("sem logo claro enviado: o principal escurecido no modo Claro", () => {
        const html = offlinePageHtml({ primaria: null, logos: { logo: "data:image/png;base64,AAAA", logoClaro: null } })
        expect(html).toContain('class="logo logo-on-light darken"')
    })
})

describe("GET /api/tema/pwa-icon/{variante}", () => {
    it("variantes nos tamanhos certos, em PNG, com cache de um ano quando versionado", async () => {
        for (const [variant, size] of [
            ["192", 192],
            ["512", 512],
            ["maskable-512", 512],
            ["apple-180", 180],
        ] as const) {
            const response = await iconRequest(variant)
            expect(response.status).toBe(200)
            expect(response.headers.get("cache-control")).toBe("public, max-age=31536000, immutable")
            expect(await pngSize(response)).toEqual(["png", size, size])
        }
    })

    it("sem ?v=: cache curto", async () => {
        expect((await iconRequest("192", "")).headers.get("cache-control")).toBe("public, max-age=300")
    })

    it("variante desconhecida responde 404", async () => {
        expect((await iconRequest("1024")).status).toBe(404)
    })

    it("logo enviado em PNG: redimensionado e embutido como PNG", async () => {
        themeState.mockResolvedValue({ primaria: null, versions: { logo: "2026-12-01T00:00:00.000Z" } })
        getThemeAssetFile.mockResolvedValue({ key: "tema/logo.png", contentType: "image/png" })
        const png = await sharp({ create: { width: 900, height: 200, channels: 4, background: "#ffffff" } }).png().toBuffer()
        getFileObject.mockResolvedValue({ body: new Response(new Uint8Array(png)).body })
        const html = await (await offline()).text()
        expect(html).toMatch(/class="logo logo-on-dark" src="data:image\/png;base64,/)
        // Logo principal enviado sem o claro: o principal escurecido.
        expect(html).toContain('class="logo logo-on-light darken"')
    })

    it("ícone enviado: gerado a partir do arquivo do Storage", async () => {
        themeState.mockResolvedValue(UPLOADED)
        getThemeAssetFile.mockResolvedValue({ key: "tema/icone.png", contentType: "image/png" })
        const png = await sharp({ create: { width: 64, height: 64, channels: 4, background: "#00ff00" } }).png().toBuffer()
        getFileObject.mockResolvedValue({ body: new Response(new Uint8Array(png)).body })
        const response = await iconRequest("192")
        const { data } = await sharp(Buffer.from(await response.arrayBuffer())).raw().toBuffer({ resolveWithObject: true })
        expect([data[0], data[1], data[2]]).toEqual([0, 255, 0])
    })

    it("ícone enviado ilegível: o de fábrica, sem guardar (o próximo pedido tenta o enviado de novo)", async () => {
        themeState.mockResolvedValue(UPLOADED)
        getThemeAssetFile.mockResolvedValue({ key: "tema/icone.png", contentType: "image/png" })
        getFileObject.mockRejectedValue(new Error("storage fora do ar"))
        expect((await iconRequest("512")).status).toBe(200)
        expect((await iconRequest("512")).status).toBe(200)
        expect(getFileObject).toHaveBeenCalledTimes(2)
    })

    it("de fábrica: gerado uma vez por tema e variante", async () => {
        await iconRequest("192")
        await iconRequest("192", "?v=outra")
        expect(themeState).toHaveBeenCalledTimes(2)
        expect(getThemeAssetFile).not.toHaveBeenCalled()
    })
})
