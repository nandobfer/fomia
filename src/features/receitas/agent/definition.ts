import { defineAiAgent } from "@nandobfer/integracoes/ia/agents"
import { RECIPE_AGENT_ID, RECIPE_AGENT_LABEL, RECIPE_AGENT_SETTINGS_KEY } from "../constants"

/** Agente Chef (hub "Agentes"): monta e ajusta as receitas a partir do pedido, das restrições e da despensa. */
export const RECIPE_AGENT = defineAiAgent({
    id: RECIPE_AGENT_ID,
    label: RECIPE_AGENT_LABEL,
    role: "Monta receitas sob medida a partir do pedido, das restrições e da despensa de cada pessoa, e as ajusta quando ela pede",
    settingsKeys: [RECIPE_AGENT_SETTINGS_KEY],
})
