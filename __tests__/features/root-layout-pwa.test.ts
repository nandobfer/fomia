import { beforeEach, describe, expect, it, vi } from "vitest"

/**
 * Layout raiz no app instalável (FOM-9): `viewport-fit=cover`, cor da barra pelo modo da pessoa, `appleWebApp` do iOS e
 * o `apple-touch-icon` gerado do Tema (versionado pela primária).
 */

const themeState = vi.fn()
const cookieValue = vi.fn<() => string | undefined>()
vi.mock("next/font/google", () => ({ Inter: () => ({ variable: "font-inter" }) }))
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => (cookieValue() ? { value: cookieValue() } : undefined) }) }))
vi.mock("@/features/theme/server/state", () => ({ getThemeState: () => themeState() }))
vi.mock("@/auth", () => ({ auth: async () => null }))
vi.mock("@/lib/pusher/public-config", () => ({ getPusherClientConfig: async () => null }))

const { generateMetadata, generateViewport } = await import("@/app/layout")
const { pwaThemeColors } = await import("@/lib/theme/pwa")

beforeEach(() => {
    themeState.mockReset().mockResolvedValue({ primaria: null, versions: {} })
    cookieValue.mockReset()
})

describe("layout raiz: PWA", () => {
    it("viewport: tela toda e barra no fundo do modo da pessoa", async () => {
        cookieValue.mockReturnValue("light")
        expect(await generateViewport()).toEqual({ width: "device-width", initialScale: 1, viewportFit: "cover", themeColor: pwaThemeColors(null).light })
        cookieValue.mockReturnValue(undefined)
        expect((await generateViewport()).themeColor).toBe(pwaThemeColors(null).dark)
    })

    it("metadata: app do iOS e apple-touch-icon que muda com a primária", async () => {
        const factory = await generateMetadata()
        expect(factory.appleWebApp).toEqual({ capable: true, title: "FomIA", statusBarStyle: "black" })
        expect(factory.icons).toMatchObject({ icon: "/brand/icone.svg" })
        const apple = (factory.icons as { apple: string }).apple
        expect(apple).toMatch(/^\/api\/tema\/pwa-icon\/apple-180\?v=/)
        themeState.mockResolvedValue({ primaria: "#1c5d7a", versions: {} })
        expect(((await generateMetadata()).icons as { apple: string }).apple).not.toBe(apple)
    })
})
