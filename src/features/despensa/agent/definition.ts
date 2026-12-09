import { defineAiAgent } from "@nandobfer/integracoes/ia/agents"
import { PANTRY_AGENT_ID, PANTRY_AGENT_LABEL, PANTRY_AGENT_SETTINGS_KEY } from "../constants"

/** Agente de Despensa (hub "Agentes"): lê todo envio da Minha despensa — texto, fotos de embalagem e nota fiscal. */
export const PANTRY_AGENT = defineAiAgent({
    id: PANTRY_AGENT_ID,
    label: PANTRY_AGENT_LABEL,
    role: "Lê o texto e as fotos de embalagem e de nota fiscal enviados à Minha despensa e propõe os itens para conferência",
    settingsKeys: [PANTRY_AGENT_SETTINGS_KEY],
})

/** O modelo lê imagem? `true`/`false` quando o provedor informa as modalidades; `null` quando não se sabe. */
export function modelReadsImages(inputModalities: readonly string[] | undefined | null): boolean | null {
    if (!inputModalities || inputModalities.length === 0) return null
    return inputModalities.some((modality) => modality === "image" || modality.startsWith("image/"))
}
