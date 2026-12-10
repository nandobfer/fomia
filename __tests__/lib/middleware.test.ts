import { beforeEach, describe, expect, it, vi } from "vitest"
import { NextRequest } from "next/server"

const getToken = vi.fn()
vi.mock("next-auth/jwt", () => ({ getToken: (...args: unknown[]) => getToken(...args) }))

const { default: middleware, isPublicRoute } = await import("@/proxy")

const request = (path: string) => new NextRequest(new URL(path, "http://app.test"))

describe("proxy de autenticação", () => {
    beforeEach(() => getToken.mockReset())

    it("rotas públicas passam sem sessão", async () => {
        getToken.mockResolvedValue(null)
        for (const path of ["/", "/termos", "/privacidade", "/sign-in", "/api/health", "/api/tema/assets/logo", "/api/engramind/webhook", "/api/v1/whoami", "/api/openapi.json"]) {
            expect(isPublicRoute(path)).toBe(true)
            expect((await middleware(request(path))).headers.get("location")).toBeNull()
        }
    })

    it("app instalável (FOM-9): manifest, service worker, página offline e ícones sem sessão; parecidos continuam protegidos", async () => {
        getToken.mockResolvedValue(null)
        for (const path of ["/manifest.webmanifest", "/sw.js", "/offline.html", "/sw-shell.json", "/api/tema/pwa-icon/192"]) {
            expect(isPublicRoute(path)).toBe(true)
            expect((await middleware(request(path))).headers.get("location")).toBeNull()
        }
        for (const path of ["/sw.js/x", "/offline.html.bak", "/manifest.webmanifest/x"]) expect(isPublicRoute(path)).toBe(false)
    })

    it("arquivos de /vendor (MediaPipe e zxing) passam sem sessão, sem 307 que herdaria o cache imutável; parecidos continuam protegidos", async () => {
        getToken.mockResolvedValue(null)
        for (const path of ["/vendor/mediapipe/r2/1.3.0/vision_wasm_module_internal.wasm", "/vendor/mediapipe/r2/1.3.0/vision_wasm_module_internal.js", "/vendor/mediapipe/r2/models/magic_touch-e24338a7.tflite", "/vendor/mediapipe/1.3.0/vision_wasm_module_internal.js", "/vendor/zxing/zxing_reader.wasm"]) {
            expect(isPublicRoute(path)).toBe(true)
            const response = await middleware(request(path))
            expect(response.status).not.toBe(307)
            expect(response.headers.get("location")).toBeNull()
        }
        for (const path of ["/vendor", "/vendorx", "/vendorx/a.js"]) expect(isPublicRoute(path)).toBe(false)
        expect((await middleware(request("/vendorx/a.js"))).status).toBe(307)
    })

    it("página sem sessão vai para a entrada levando o destino", async () => {
        getToken.mockResolvedValue(null)
        const response = await middleware(request("/administracao/usuarios"))
        expect(response.status).toBe(307)
        expect(response.headers.get("location")).toBe("http://app.test/sign-in?callbackUrl=%2Fadministracao%2Fusuarios")
    })

    it("API sem sessão responde 401 em JSON", async () => {
        getToken.mockResolvedValue(null)
        const response = await middleware(request("/api/users"))
        expect(response.status).toBe(401)
        expect(await response.json()).toMatchObject({ success: false, code: "UNAUTHENTICATED" })
    })

    it("com sessão, a tela de entrada manda para o destino seguro", async () => {
        getToken.mockResolvedValue({ id: "665f00000000000000000001" })
        const response = await middleware(request("/sign-in?callbackUrl=https://evil.com"))
        expect(response.headers.get("location")).toBe("http://app.test/inicio")
    })
})
