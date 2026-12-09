import { AI_PROVIDER_IDS, isCustomAiProviderId, type AiProviderId } from "@nandobfer/integracoes/ia"
import { AI_AGENT_SETTINGS_DEFAULTS, aiAgentSettingsSchema, type AiAgentSettings, type AiAgentSettingsDto } from "@nandobfer/integracoes/ia/agents"
import { agentAvailability, assertAgentCatalog, loadAgentSettings, normalizeProviderFields, persistAgentSettings, type AiAgentAvailability, type AiAgentCheck, type AiProviderSettings } from "@nandobfer/integracoes/ia/agents/server"
import { DomainError } from "@/lib/api/route"
import { PANTRY_AGENT_LABEL, PANTRY_AGENT_SETTINGS_KEY } from "../constants"

/**
 * Configuração do Agente de Despensa (`ai_feature_settings`, chave `despensa`), no formato padrão dos agentes de texto
 * da central. Ponto único de leitura, gravação e disponibilidade.
 */

export const loadPantryAgentSettings = () => loadAgentSettings(PANTRY_AGENT_SETTINGS_KEY, aiAgentSettingsSchema, AI_AGENT_SETTINGS_DEFAULTS)

/** Id de provedor fixo ou customizado (`custom-<slug>`; a existência é conferida no catálogo). */
export const isPantryProviderId = (value: string): value is AiProviderId => (AI_PROVIDER_IDS as readonly string[]).includes(value) || isCustomAiProviderId(value)

function providerSettings(settings: AiAgentSettings): AiProviderSettings {
    return { ...settings, provider: settings.provider && isPantryProviderId(settings.provider) ? settings.provider : null }
}

const label = `"${PANTRY_AGENT_LABEL}"`

/** Pode ler envios agora? (ligado, provedor conectado e modelo escolhido). */
export async function pantryAgentAvailability(settings?: AiAgentSettings): Promise<AiAgentAvailability> {
    const current = settings ?? (await loadPantryAgentSettings()).settings
    return agentAvailability(providerSettings(current), label)
}

export async function getPantryAgentSettingsDto(): Promise<AiAgentSettingsDto> {
    const { settings, isDefault } = await loadPantryAgentSettings()
    const availability = await pantryAgentAvailability(settings)
    return { settings, isDefault, disponivel: availability.available, motivo: availability.reason }
}

export async function savePantryAgentSettings(input: AiAgentSettings, actorId: string): Promise<AiAgentSettingsDto> {
    if (input.provider && !isPantryProviderId(input.provider)) throw new DomainError(400, "Provedor desconhecido.", "VALIDATION_ERROR")
    const next = normalizeProviderFields(providerSettings(input) as AiProviderSettings & AiAgentSettings)
    await assertAgentCatalog(next, next.fallbacks)
    const before = await loadPantryAgentSettings()
    await persistAgentSettings(PANTRY_AGENT_SETTINGS_KEY, { ...input, ...next }, actorId, before)
    return getPantryAgentSettingsDto()
}

/** Linha do teste do hub "Agentes". */
export async function pantryAgentCheck(): Promise<AiAgentCheck> {
    const { settings } = await loadPantryAgentSettings()
    let availability = await pantryAgentAvailability(settings)
    if (settings.enabled && availability.available) {
        try {
            await assertAgentCatalog(providerSettings(settings), settings.fallbacks)
        } catch (error) {
            availability = { available: false, reason: error instanceof Error ? error.message : "Modelo indisponível no provedor" }
        }
    }
    return { label: PANTRY_AGENT_LABEL, enabled: settings.enabled, availability }
}
