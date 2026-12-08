import { describe, expect, it } from "vitest"
import { themeStyles } from "@/features/theme/palette"
import { themeLogos } from "@/lib/theme/assets"

describe("paleta do tema no layout raiz", () => {
    it("liga os tokens do shadcn aos dois modos e deriva tudo da cor de fábrica", () => {
        const css = themeStyles(null)
        expect(css).toContain("--background: light-dark(var(--tema-elevation-surface-light), var(--tema-elevation-surface-dark));")
        expect(css).toContain(":root:root {")
        expect(css).toMatch(/--tema-brand-bold-light: #[0-9A-F]{6};/)
        expect(css).toContain("--chart-1: #")
    })

    it("troca a paleta inteira (marca e neutros) quando a primária muda", () => {
        const purple = themeStyles(null)
        const blue = themeStyles("#0057FF")
        const surface = (css: string) => /--tema-elevation-surface-dark: (#[0-9A-F]{6});/.exec(css)?.[1]
        expect(surface(blue)).toBeDefined()
        expect(surface(blue)).not.toBe(surface(purple))
        expect(themeStyles("azul")).toBe(purple)
    })
})

describe("logos do tema", () => {
    it("sem envio, os de fábrica dos dois modos", () => {
        expect(themeLogos({})).toEqual({ dark: "/brand/logo.svg", light: "/brand/logo-claro.svg" })
    })

    it("só o principal enviado: o Claro escurece o principal (light = null)", () => {
        const logos = themeLogos({ logo: "2026-11-30T10:00:00.000Z" })
        expect(logos.dark).toContain("/api/tema/assets/logo?v=")
        expect(logos.light).toBeNull()
    })

    it("o logo para fundo claro enviado vale no Claro", () => {
        const logos = themeLogos({ logo: "2026-11-30T10:00:00.000Z", logoClaro: "2026-11-30T11:00:00.000Z" })
        expect(logos.light).toContain("/api/tema/assets/logoClaro?v=")
    })
})
