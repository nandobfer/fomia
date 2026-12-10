import { beforeEach, describe, expect, it, vi } from "vitest"
import { NextRequest } from "next/server"
import type { CameraVisionSettings } from "@/features/despensa/camera-vision"

/**
 * Configuração do reconhecimento da câmera da foto (aba "Câmera da foto" do hub Agentes): padrão ligado com o
 * MagicTouch clássico, gravação pela central (auditoria `FeatureIA`), validação e as permissões das duas rotas.
 */

const saved = { current: null as CameraVisionSettings | null }
const persist = vi.fn(async (...args: [key: string, next: CameraVisionSettings, actor: string, before: unknown]) => {
    saved.current = args[1]
})
let session: { userId: string; permissions: string[] } = { userId: "u1", permissions: [] }

vi.mock("@nandobfer/integracoes/ia/agents/server", () => ({
    loadAgentSettings: async (_key: string, _schema: unknown, defaults: CameraVisionSettings) => ({ settings: saved.current ?? defaults, isDefault: !saved.current, updatedAt: null }),
    persistAgentSettings: (key: string, next: CameraVisionSettings, actor: string, before: unknown) => persist(key, next, actor, before),
}))
vi.mock("@/lib/db", () => ({ dbConnect: vi.fn(async () => undefined) }))
vi.mock("@/features/legal/server/current", () => ({ isTermsAcceptancePending: async () => false }))
vi.mock("@/lib/auth/context", async (original) => {
    const actual = await original<typeof import("@/lib/auth/context")>()
    return {
        ...actual,
        requireAuth: async () => ({ userId: session.userId, user: { id: session.userId, nome: "x", email: "x@x", aceiteTermosVersao: 1 }, roles: [], effective: new Set(session.permissions) }),
    }
})

const service = await import("@/features/despensa/server/camera-vision-settings")
const cameraRoute = await import("@/app/api/despensa/camera/route")
const settingsRoute = await import("@/app/api/despensa/camera/configuracao/route")

const params = { params: Promise.resolve({}) }
const request = (url: string, init?: RequestInit) => new NextRequest(new URL(url, "http://localhost"), init as ConstructorParameters<typeof NextRequest>[1])
const put = (body: unknown) => settingsRoute.PUT(request("/api/despensa/camera/configuracao", { method: "PUT", body: JSON.stringify(body), headers: { "content-type": "application/json" } }), params)

describe("configuração do reconhecimento da câmera", () => {
    beforeEach(() => {
        saved.current = null
        persist.mockClear()
        session = { userId: "u1", permissions: [] }
    })

    it("sem nada salvo: ligado, com o MagicTouch clássico", async () => {
        expect(await service.getCameraVisionSettingsDto()).toEqual({ settings: { enabled: true, model: "magic-touch" }, isDefault: true })
        expect(await service.getCameraVisionConfig()).toEqual({ model: "magic-touch" })
    })

    it("grava pela central (chave camera-visao, com o estado anterior para a auditoria)", async () => {
        const dto = await service.saveCameraVisionSettings({ enabled: true, model: "interactive-segmentation" }, "admin")
        expect(persist).toHaveBeenCalledWith("camera-visao", { enabled: true, model: "interactive-segmentation" }, "admin", expect.objectContaining({ isDefault: true }))
        expect(dto).toEqual({ settings: { enabled: true, model: "interactive-segmentation" }, isDefault: false })
        expect(await service.getCameraVisionConfig()).toEqual({ model: "interactive-segmentation" })
    })

    it("desligado: a câmera não recebe modelo", async () => {
        saved.current = { enabled: false, model: "magic-touch" }
        expect(await service.getCameraVisionConfig()).toBeNull()
        session.permissions = ["pantry.use"]
        const response = await cameraRoute.GET(request("/api/despensa/camera"), params)
        expect((await response.json()).data).toEqual({ vision: null })
    })

    it("quem usa a despensa lê só o modelo; a configuração exige as permissões das integrações", async () => {
        session.permissions = ["pantry.use"]
        const camera = await cameraRoute.GET(request("/api/despensa/camera"), params)
        expect(camera.status).toBe(200)
        expect((await camera.json()).data).toEqual({ vision: { model: "magic-touch" } })
        expect((await settingsRoute.GET(request("/api/despensa/camera/configuracao"), params)).status).toBe(403)
        expect((await put({ enabled: false, model: "magic-touch" })).status).toBe(403)
        expect(persist).not.toHaveBeenCalled()
    })

    it("integrations.view lê a configuração, mas só integrations.edit grava; sem pantry.use, a rota da câmera recusa", async () => {
        session.permissions = ["integrations.view"]
        const read = await settingsRoute.GET(request("/api/despensa/camera/configuracao"), params)
        expect(read.status).toBe(200)
        expect((await read.json()).data.settings).toEqual({ enabled: true, model: "magic-touch" })
        expect((await put({ enabled: false, model: "magic-touch" })).status).toBe(403)
        expect((await cameraRoute.GET(request("/api/despensa/camera"), params)).status).toBe(403)

        session.permissions = ["integrations.view", "integrations.edit"]
        const written = await put({ enabled: false, model: "magic-touch" })
        expect(written.status).toBe(200)
        expect(saved.current).toEqual({ enabled: false, model: "magic-touch" })
    })

    it("modelo fora do catálogo é recusado sem gravar", async () => {
        session.permissions = ["integrations.view", "integrations.edit"]
        const response = await put({ enabled: true, model: "outro" })
        expect(response.status).toBe(400)
        expect(persist).not.toHaveBeenCalled()
    })
})
