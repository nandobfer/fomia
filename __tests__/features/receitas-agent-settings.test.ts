import { beforeEach, describe, expect, it, vi } from "vitest"
import { chefAgentSettingsSchema, restrictionKeyOf, type ChefAgentSettings } from "@/features/receitas/schemas"

/**
 * Configuração do Agente Chef: o JEV não é aceito, a lista de restrições é gravada junto (e validada: sem repetidas nem
 * vazias), e a lista de fábrica vale enquanto nada foi salvo.
 */

const saved = { current: null as ChefAgentSettings | null }
const persist = vi.fn(async (_key: string, next: ChefAgentSettings) => {
    saved.current = next
})

vi.mock("@nandobfer/integracoes/ia/agents/server", () => ({
    loadAgentSettings: async (_key: string, _schema: unknown, defaults: ChefAgentSettings) => ({ settings: saved.current ?? defaults, isDefault: !saved.current, updatedAt: null }),
    persistAgentSettings: (key: string, next: ChefAgentSettings) => persist(key, next),
    normalizeProviderFields: <T>(input: T) => input,
    assertAgentCatalog: async () => undefined,
    agentAvailability: async (settings: { enabled: boolean; provider: string | null; model: string | null }) =>
        settings.enabled && settings.provider && settings.model ? { available: true, reason: null } : { available: false, reason: "Escolha o provedor e o modelo" },
}))

const service = await import("@/features/receitas/server/agent-settings")

const settings = (overrides: Partial<ChefAgentSettings> = {}): ChefAgentSettings => ({ enabled: true, provider: "gemini", model: "m", agent: null, variant: null, temperature: null, maxOutputTokens: null, fallbacks: [], instrucoes: "", restricoes: [{ chave: "vegano", rotulo: "Vegano" }], ...overrides })

describe("configuração do Agente Chef", () => {
    beforeEach(() => {
        saved.current = null
        persist.mockClear()
    })

    it("sem nada salvo, vale a lista de fábrica com as 10 restrições", async () => {
        const dto = await service.getChefAgentSettingsDto()
        expect(dto.settings.restricoes.map((option) => option.rotulo)).toEqual(["Vegetariano", "Vegano", "Sem glúten", "Sem lactose", "Gestante", "Sem açúcar", "Low carb", "Pouco sódio", "Sem frutos do mar", "Sem porco"])
        expect(dto.disponivel).toBe(false)
    })

    it("JEV não pode ser salvo e não parece operacional", async () => {
        await expect(service.saveChefAgentSettings(settings({ provider: "jev" }), "admin")).rejects.toMatchObject({ status: 400 })
        expect(persist).not.toHaveBeenCalled()
        saved.current = settings({ provider: "jev" })
        expect((await service.chefAgentAvailability()).available).toBe(false)
    })

    it("grava a lista de restrições junto da configuração", async () => {
        const dto = await service.saveChefAgentSettings(settings({ restricoes: [{ chave: "vegano", rotulo: "Vegano estrito" }] }), "admin")
        expect(persist).toHaveBeenCalledWith("receitas", expect.objectContaining({ restricoes: [{ chave: "vegano", rotulo: "Vegano estrito" }] }))
        expect(dto).toMatchObject({ disponivel: true, settings: { restricoes: [{ chave: "vegano", rotulo: "Vegano estrito" }] } })
    })

    it("o schema recusa restrição repetida (sem acento nem caixa), vazia ou com chave inválida", () => {
        expect(chefAgentSettingsSchema.safeParse(settings({ restricoes: [{ chave: "a", rotulo: "Sem glúten" }, { chave: "b", rotulo: "sem gluten" }] })).success).toBe(false)
        expect(chefAgentSettingsSchema.safeParse(settings({ restricoes: [{ chave: "a", rotulo: "  " }] })).success).toBe(false)
        expect(chefAgentSettingsSchema.safeParse(settings({ restricoes: [{ chave: "Com Espaço", rotulo: "X" }] })).success).toBe(false)
        expect(chefAgentSettingsSchema.safeParse(settings()).success).toBe(true)
    })

    it("a chave de uma restrição nova é um slug que não colide", () => {
        expect(restrictionKeyOf("Sem Glúten!", [])).toBe("sem-gluten")
        expect(restrictionKeyOf("Sem glúten", ["sem-gluten"])).toBe("sem-gluten-2")
    })
})
