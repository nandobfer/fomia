import { isAiTextProviderId, type AiProviderId } from "@nandobfer/integracoes/ia"
import { AI_AGENT_SETTINGS_DEFAULTS } from "@nandobfer/integracoes/ia/agents"
import { agentAvailability, assertAgentCatalog, loadAgentSettings, normalizeProviderFields, persistAgentSettings, type AiAgentAvailability, type AiAgentCheck, type AiProviderSettings } from "@nandobfer/integracoes/ia/agents/server"
import { DomainError } from "@/lib/api/route"
import { DEFAULT_RECIPE_RESTRICTIONS, RECIPE_AGENT_LABEL, RECIPE_AGENT_SETTINGS_KEY } from "../constants"
import { chefAgentSettingsSchema, type ChefAgentSettings } from "../schemas"

/**
 * Configuração do Agente Chef (`ai_feature_settings`, chave `receitas`): a configuração padrão dos agentes de texto mais
 * a lista de restrições e preferências da tela de Receitas. Ponto único de leitura, gravação e disponibilidade: só
 * provedores que geram texto (o JEV não gera).
 */

export const CHEF_AGENT_SETTINGS_DEFAULTS: ChefAgentSettings = { ...AI_AGENT_SETTINGS_DEFAULTS, restricoes: DEFAULT_RECIPE_RESTRICTIONS.map((option) => ({ ...option })) }

export interface ChefAgentSettingsDto {
    settings: ChefAgentSettings
    isDefault: boolean
    disponivel: boolean
    motivo: string | null
}

export const loadChefAgentSettings = () => loadAgentSettings(RECIPE_AGENT_SETTINGS_KEY, chefAgentSettingsSchema, CHEF_AGENT_SETTINGS_DEFAULTS)

export const CHEF_NON_TEXT_PROVIDER_MESSAGE = "O provedor escolhido não gera texto. Escolha outro em Integrações › Agentes."

function providerSettings(settings: ChefAgentSettings): AiProviderSettings & ChefAgentSettings {
    return { ...settings, provider: settings.provider && isAiTextProviderId(settings.provider) ? (settings.provider as AiProviderId) : null }
}

/** Pode gerar agora? Ligado, provedor de texto conectado e modelo escolhido. */
export async function chefAgentAvailability(settings?: ChefAgentSettings): Promise<AiAgentAvailability> {
    const current = settings ?? (await loadChefAgentSettings()).settings
    if (current.provider && !isAiTextProviderId(current.provider)) return { available: false, reason: CHEF_NON_TEXT_PROVIDER_MESSAGE }
    return agentAvailability(providerSettings(current), `"${RECIPE_AGENT_LABEL}"`)
}

export async function getChefAgentSettingsDto(): Promise<ChefAgentSettingsDto> {
    const { settings, isDefault } = await loadChefAgentSettings()
    const availability = await chefAgentAvailability(settings)
    return { settings, isDefault, disponivel: availability.available, motivo: availability.reason }
}

/** Grava a configuração (schema já validado na rota: restrições sem repetidas, no máximo 30). JEV: 400, nada gravado. */
export async function saveChefAgentSettings(input: ChefAgentSettings, actorId: string): Promise<ChefAgentSettingsDto> {
    if (input.provider && !isAiTextProviderId(input.provider)) throw new DomainError(400, CHEF_NON_TEXT_PROVIDER_MESSAGE, "VALIDATION_ERROR")
    const next = normalizeProviderFields(providerSettings(input))
    await assertAgentCatalog(next, next.fallbacks)
    const before = await loadChefAgentSettings()
    await persistAgentSettings<ChefAgentSettings>(RECIPE_AGENT_SETTINGS_KEY, { ...input, ...next, restricoes: input.restricoes }, actorId, before)
    return getChefAgentSettingsDto()
}

/** Linha do teste do hub "Agentes" (sem gerar: nada é gasto no teste). */
export async function chefAgentCheck(): Promise<AiAgentCheck> {
    const { settings } = await loadChefAgentSettings()
    let availability = await chefAgentAvailability(settings)
    if (settings.enabled && availability.available) {
        try {
            await assertAgentCatalog(providerSettings(settings), settings.fallbacks)
        } catch (error) {
            availability = { available: false, reason: error instanceof Error ? error.message : "Modelo indisponível no provedor" }
        }
    }
    return { label: RECIPE_AGENT_LABEL, enabled: settings.enabled, availability }
}
