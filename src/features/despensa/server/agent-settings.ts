import { isAiTextProviderId, type AiProviderId } from "@nandobfer/integracoes/ia"
import { AI_AGENT_SETTINGS_DEFAULTS, aiAgentSettingsSchema, type AiAgentSettings, type AiAgentSettingsDto } from "@nandobfer/integracoes/ia/agents"
import { agentAvailability, assertAgentCatalog, loadAgentSettings, normalizeProviderFields, persistAgentSettings, type AiAgentAvailability, type AiAgentCheck, type AiProviderSettings } from "@nandobfer/integracoes/ia/agents/server"
import { DomainError } from "@/lib/api/route"
import { PANTRY_AGENT_LABEL, PANTRY_AGENT_SETTINGS_KEY } from "../constants"
import { modelsWithoutImageInput } from "./model-modalities"

/**
 * Configuração do Agente de Despensa (`ai_feature_settings`, chave `despensa`), no formato padrão dos agentes de texto
 * da central. Ponto único de leitura, gravação e disponibilidade: só provedores que geram texto (o JEV não gera) e
 * nenhum modelo, principal ou reserva, que sabidamente não lê imagem.
 */

export const loadPantryAgentSettings = () => loadAgentSettings(PANTRY_AGENT_SETTINGS_KEY, aiAgentSettingsSchema, AI_AGENT_SETTINGS_DEFAULTS)

/** Provedor que gera texto (fixo ou customizado); o JEV fica de fora. */
export const isPantryProviderId = (value: string): value is AiProviderId => isAiTextProviderId(value)

export const NON_TEXT_PROVIDER_MESSAGE = "O provedor escolhido não gera texto. Escolha outro em Integrações › Agentes."
const nonImageMessage = (models: readonly string[]) => `${models.length > 1 ? "Os modelos" : "O modelo"} ${models.join(", ")} não ${models.length > 1 ? "leem" : "lê"} imagens. Escolha um modelo que leia imagens.`

function providerSettings(settings: AiAgentSettings): AiProviderSettings {
    return { ...settings, provider: settings.provider && isPantryProviderId(settings.provider) ? settings.provider : null }
}

const chainModels = (settings: AiAgentSettings) => [settings.model ?? "", ...settings.fallbacks.map((fallback) => fallback.model)]
const label = `"${PANTRY_AGENT_LABEL}"`

/**
 * Pode ler envios agora? Ligado, provedor de texto conectado, modelo escolhido e nenhum modelo da corrente que a leitura
 * executa (principal e reservas) sabidamente sem imagem.
 */
export async function pantryAgentAvailability(settings?: AiAgentSettings): Promise<AiAgentAvailability> {
    const current = settings ?? (await loadPantryAgentSettings()).settings
    if (current.provider && !isPantryProviderId(current.provider)) return { available: false, reason: NON_TEXT_PROVIDER_MESSAGE }
    const availability = await agentAvailability(providerSettings(current), label)
    if (!availability.available || !current.provider || !current.model) return availability
    const blocked = await modelsWithoutImageInput(current.provider as AiProviderId, chainModels(current))
    return blocked.length ? { available: false, reason: nonImageMessage(blocked) } : availability
}

export async function getPantryAgentSettingsDto(): Promise<AiAgentSettingsDto> {
    const { settings, isDefault } = await loadPantryAgentSettings()
    const availability = await pantryAgentAvailability(settings)
    return { settings, isDefault, disponivel: availability.available, motivo: availability.reason }
}

export async function savePantryAgentSettings(input: AiAgentSettings, actorId: string): Promise<AiAgentSettingsDto> {
    if (input.provider && !isPantryProviderId(input.provider)) throw new DomainError(400, NON_TEXT_PROVIDER_MESSAGE, "VALIDATION_ERROR")
    const next = normalizeProviderFields(providerSettings(input) as AiProviderSettings & AiAgentSettings)
    await assertAgentCatalog(next, next.fallbacks)
    if (next.provider) {
        const blocked = await modelsWithoutImageInput(next.provider, chainModels(next))
        if (blocked.length) throw new DomainError(400, nonImageMessage(blocked), "MODEL_WITHOUT_IMAGE_INPUT")
    }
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
            const blocked = await modelsWithoutImageInput(settings.provider as AiProviderId, chainModels(settings))
            if (blocked.length) availability = { available: false, reason: nonImageMessage(blocked) }
        } catch (error) {
            availability = { available: false, reason: error instanceof Error ? error.message : "Modelo indisponível no provedor" }
        }
    }
    return { label: PANTRY_AGENT_LABEL, enabled: settings.enabled, availability }
}
