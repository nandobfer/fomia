import { beforeEach, describe, expect, it, vi } from "vitest"
import type { AiAgentSettings } from "@nandobfer/integracoes/ia/agents"
import type { AiModelDto } from "@nandobfer/integracoes/ia"

/**
 * Configuração do Agente de Despensa no servidor: o JEV (não gera texto) não é aceito nem parece operacional, e
 * modelos que sabidamente não leem imagem (principal ou reserva) são recusados; modalidade desconhecida passa (D1).
 */

const saved = { current: null as AiAgentSettings | null }
const persist = vi.fn(async (_key: string, next: AiAgentSettings) => {
    saved.current = next
})
const models: AiModelDto[] = [
    { id: "visao", name: "Visão", variants: [], group: null, contextWindow: null, free: false, inputModalities: ["text", "image/png"] },
    { id: "texto", name: "Texto", variants: [], group: null, contextWindow: null, free: false, inputModalities: ["text"] },
    { id: "desconhecido", name: "?", variants: [], group: null, contextWindow: null, free: false },
]

vi.mock("@nandobfer/integracoes/ia/agents/server", () => ({
    loadAgentSettings: async (_key: string, _schema: unknown, defaults: AiAgentSettings) => ({ settings: saved.current ?? defaults, isDefault: !saved.current, updatedAt: null }),
    persistAgentSettings: (key: string, next: AiAgentSettings) => persist(key, next),
    normalizeProviderFields: <T>(input: T) => input,
    assertAgentCatalog: async () => undefined,
    agentAvailability: async (settings: { enabled: boolean; provider: string | null; model: string | null }) =>
        settings.enabled && settings.provider && settings.model ? { available: true, reason: null } : { available: false, reason: "Escolha o provedor e o modelo" },
}))
vi.mock("@nandobfer/integracoes/modules/integrations/ia/ai/catalog", () => ({ listAiModels: async () => models }))

const service = await import("@/features/despensa/server/agent-settings")

const settings = (overrides: Partial<AiAgentSettings> = {}): AiAgentSettings => ({ enabled: true, provider: "gemini", model: "visao", agent: null, variant: null, temperature: null, maxOutputTokens: null, fallbacks: [], instrucoes: "", ...overrides })

describe("configuração do Agente de Despensa", () => {
    beforeEach(() => {
        saved.current = null
        persist.mockClear()
    })

    it("JEV não pode ser salvo", async () => {
        await expect(service.savePantryAgentSettings(settings({ provider: "jev", model: "decisao" }), "admin")).rejects.toMatchObject({ status: 400 })
        expect(persist).not.toHaveBeenCalled()
    })

    it("JEV já gravado não parece operacional", async () => {
        saved.current = settings({ provider: "jev", model: "decisao" })
        expect(await service.pantryAgentAvailability()).toEqual({ available: false, reason: service.NON_TEXT_PROVIDER_MESSAGE })
        expect((await service.pantryAgentCheck()).availability.available).toBe(false)
    })

    it("recusa modelo principal ou reserva que sabidamente não lê imagem", async () => {
        await expect(service.savePantryAgentSettings(settings({ model: "texto" }), "admin")).rejects.toMatchObject({ status: 400, code: "MODEL_WITHOUT_IMAGE_INPUT" })
        await expect(service.savePantryAgentSettings(settings({ fallbacks: [{ model: "texto", variant: null }] }), "admin")).rejects.toMatchObject({ code: "MODEL_WITHOUT_IMAGE_INPUT" })
        expect(persist).not.toHaveBeenCalled()
    })

    it("modelo de modalidade desconhecida é aceito (D1)", async () => {
        const dto = await service.savePantryAgentSettings(settings({ model: "desconhecido" }), "admin")
        expect(persist).toHaveBeenCalled()
        expect(dto.disponivel).toBe(true)
    })

    it("configuração antiga com principal válido e reserva sem imagem fica indisponível (a leitura executa a corrente)", async () => {
        saved.current = settings({ model: "visao", fallbacks: [{ model: "texto", variant: null }] })
        expect(await service.pantryAgentAvailability()).toMatchObject({ available: false, reason: expect.stringContaining("texto") })
        saved.current = settings({ model: "visao", fallbacks: [{ model: "desconhecido", variant: null }] })
        expect((await service.pantryAgentAvailability()).available).toBe(true)
    })

    it("configuração antiga com modelo sem imagem fica indisponível", async () => {
        saved.current = settings({ model: "texto" })
        expect(await service.pantryAgentAvailability()).toMatchObject({ available: false, reason: expect.stringContaining("não lê imagens") })
    })
})
