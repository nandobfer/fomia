import { describe, expect, it } from "vitest"
import { deriveTheme } from "@nandobfer/integracoes/tema"
import { buildManifest, isPwaIconVariant, pwaIconRoute, pwaManifestColor, pwaThemeColors, pwaVersionStamp, themeIcons } from "@/lib/theme/pwa"
import { DEFAULT_PRIMARY } from "@/lib/theme/assets"

/** App instalável (FOM-9): identidade, cores, ícones versionados e manifest. */
describe("PWA: módulo puro", () => {
    const surface = (primaria: string | null) => deriveTheme(primaria, { defaultPrimary: DEFAULT_PRIMARY }).neutrals["elevation-surface"]

    it("cores: barra = fundo do modo da pessoa; splash = fundo do Escuro", () => {
        expect(pwaThemeColors(null)).toEqual({ light: surface(null).light, dark: surface(null).dark })
        expect(pwaManifestColor("#1c5d7a")).toBe(surface("#1c5d7a").dark)
        expect(pwaManifestColor("#1c5d7a")).not.toBe(pwaManifestColor(null))
    })

    it("URL do ícone muda com a primária e com o envio do ícone, e fica no subcaminho", () => {
        const base = { primaria: null, versions: {} }
        const factory = pwaIconRoute("512", base, "b1", "")
        expect(factory).toMatch(/^\/api\/tema\/pwa-icon\/512\?v=fabrica-b1\./)
        expect(pwaIconRoute("512", { ...base, primaria: "#1c5d7a" }, "b1", "")).not.toBe(factory)
        expect(pwaIconRoute("512", { ...base, versions: { icone: "2026-12-01T00:00:00.000Z" } }, "b1", "")).toContain(encodeURIComponent("2026-12-01T00:00:00.000Z"))
        expect(pwaIconRoute("512", base, "b1", "/fomia")).toMatch(/^\/fomia\/api\/tema\/pwa-icon\/512\?v=/)
    })

    it("marca de versão muda com o build, a primária e os arquivos do Tema", () => {
        const state = { primaria: null, versions: {} }
        const stamp = pwaVersionStamp(state, "b1")
        expect(stamp).toMatch(/^b1\.[0-9a-z]+$/)
        expect(pwaVersionStamp(state, "b2")).not.toBe(stamp)
        expect(pwaVersionStamp({ ...state, primaria: "#1c5d7a" }, "b1")).not.toBe(stamp)
        expect(pwaVersionStamp({ ...state, versions: { logo: "x" } }, "b1")).not.toBe(stamp)
    })

    it("variantes de ícone conhecidas", () => {
        expect(isPwaIconVariant("maskable-512")).toBe(true)
        expect(isPwaIconVariant("1024")).toBe(false)
        expect(isPwaIconVariant("toString")).toBe(false)
    })

    it("manifest: standalone, pt-BR, início no app, escopo inteiro e ícones any + maskable", () => {
        const manifest = buildManifest({ primaria: null, versions: {} }, "", "b1")
        expect(manifest).toMatchObject({ id: "/", name: "FomIA", short_name: "FomIA", lang: "pt-BR", display: "standalone", start_url: "/inicio", scope: "/" })
        expect(manifest.orientation).toBeUndefined()
        expect(manifest.theme_color).toBe(surface(null).dark)
        expect(manifest.background_color).toBe(manifest.theme_color)
        expect(manifest.icons?.map((icon) => [icon.sizes, icon.purpose])).toEqual([
            ["192x192", "any"],
            ["512x512", "any"],
            ["512x512", "maskable"],
        ])
    })

    it("manifest com subcaminho: id, início, escopo e ícones prefixados", () => {
        const manifest = buildManifest({ primaria: null, versions: {} }, "/fomia", "b1")
        expect(manifest).toMatchObject({ id: "/fomia/", start_url: "/fomia/inicio", scope: "/fomia/" })
        expect(manifest.icons?.every((icon) => icon.src.startsWith("/fomia/api/tema/pwa-icon/"))).toBe(true)
    })

    it("ícones da metadata: favicon do Tema e apple-touch-icon versionado pela primária", () => {
        const factory = themeIcons({ primaria: null, versions: {} }, "b1", "")
        expect(factory.icon).toBe("/brand/icone.svg")
        expect(factory.apple).toMatch(/^\/api\/tema\/pwa-icon\/apple-180\?v=/)
        expect(themeIcons({ primaria: "#1c5d7a", versions: {} }, "b1", "").apple).not.toBe(factory.apple)
    })
})
