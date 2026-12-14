/**
 * Constantes das Receitas (módulo PURO: servidor e navegador): o Agente Chef, os limites do pedido, o slider de uso da
 * despensa, os básicos, as restrições de fábrica, os filtros do livro e os textos da tela.
 */

export const RECIPE_AGENT_ID = "agente-chef"
export const RECIPE_AGENT_LABEL = "Agente Chef"
export const RECIPE_AGENT_SETTINGS_KEY = "receitas"

/** Pedido: texto livre (contador a partir de 900), porções e o ajuste. */
export const RECIPE_TEXT_MAX_LENGTH = 1000
export const RECIPE_TEXT_COUNTER_FROM = 900
export const RECIPE_ADJUST_MAX_LENGTH = 500
export const RECIPE_SERVINGS_MIN = 1
export const RECIPE_SERVINGS_MAX = 12
export const RECIPE_SERVINGS_DEFAULT = 2

/** Slider "quanto da despensa": 1 = só a despensa (mais os básicos), 5 = livre para comprar tudo. */
export const PANTRY_USAGE_LEVELS = [1, 2, 3, 4, 5] as const
export type PantryUsageLevel = (typeof PANTRY_USAGE_LEVELS)[number]
export const PANTRY_USAGE_DEFAULT: PantryUsageLevel = 1
export const PANTRY_USAGE_LABELS: Record<PantryUsageLevel, string> = {
    1: "Apenas itens da despensa",
    2: "Quase tudo da despensa",
    3: "Equilibrado",
    4: "Compro o que faltar",
    5: "Posso adquirir todos os ingredientes",
}
/** A regra de cada posição, como vai para o chef. */
export const PANTRY_USAGE_RULES: Record<PantryUsageLevel, string> = {
    1: "Use SOMENTE itens disponíveis da despensa, dentro das quantidades disponíveis, mais os básicos. Nada pode ser de origem \"comprar\".",
    2: "Use quase tudo da despensa. Compras só em pouquíssimos itens (no máximo 1 ou 2, e pequenos).",
    3: "Equilibre: misture itens da despensa com algumas compras.",
    4: "Use a despensa como base e compre livremente o que faltar para completar a receita.",
    5: "Fique livre para propor a melhor receita para o pedido, comprando o que for preciso (aproveite a despensa quando combinar).",
}

/** Básicos sempre disponíveis: podem ser usados em qualquer posição e nunca são compra. */
export const RECIPE_BASICS = ["água", "sal", "óleo", "açúcar", "pimenta-do-reino"] as const

/** Vencimento: "perto do vencimento" = vence em até 7 dias. */
export const EXPIRY_SOON_DAYS = 7
export const RECIPE_TIME_ZONE = "America/Sao_Paulo"

/** O chef: correções de uma resposta recusada, itens no prompt e prazo de uma geração parada. */
export const RECIPE_CORRECTIONS_MAX = 2
export const RECIPE_PROMPT_ITEMS_LIMIT = 300
export const RECIPE_PROCESSING_TIMEOUT_MS = 15 * 60 * 1000
/** Teto técnico de uma geração (todas as tentativas e correções), mesmo sem limite configurado. */
export const RECIPE_GENERATION_DEADLINE_MS = 10 * 60 * 1000

/** Livro: página da rolagem infinita. */
export const RECIPE_PAGE_SIZE = 24

/** Eventos em `private-user-{id}` (payload mínimo: ids e estado). */
export const RECIPE_GENERATION_EVENT = "receitas-geracao-atualizada"
export const RECIPE_CHANGED_EVENT = "receitas-mudou"

/** Restrições e preferências de fábrica (a lista é editável na aba do agente). */
export interface RestrictionOption {
    chave: string
    rotulo: string
}
export const DEFAULT_RECIPE_RESTRICTIONS: readonly RestrictionOption[] = [
    { chave: "vegetariano", rotulo: "Vegetariano" },
    { chave: "vegano", rotulo: "Vegano" },
    { chave: "sem-gluten", rotulo: "Sem glúten" },
    { chave: "sem-lactose", rotulo: "Sem lactose" },
    { chave: "gestante", rotulo: "Gestante" },
    { chave: "sem-acucar", rotulo: "Sem açúcar" },
    { chave: "low-carb", rotulo: "Low carb" },
    { chave: "pouco-sodio", rotulo: "Pouco sódio" },
    { chave: "sem-frutos-do-mar", rotulo: "Sem frutos do mar" },
    { chave: "sem-porco", rotulo: "Sem porco" },
]
export const RECIPE_RESTRICTIONS_MAX = 30
export const RESTRICTION_LABEL_MAX = 40

/** Origem de um ingrediente. */
export const INGREDIENT_ORIGINS = ["despensa", "basico", "comprar"] as const
export type IngredientOrigin = (typeof INGREDIENT_ORIGINS)[number]
export const INGREDIENT_ORIGIN_LABELS: Record<IngredientOrigin, string> = { despensa: "Despensa", basico: "Básico", comprar: "Comprar" }

/** Livro: ordem e filtro de nota. */
export const RECIPE_SORTS = ["recentes", "avaliadas"] as const
export type RecipeSort = (typeof RECIPE_SORTS)[number]
export const RECIPE_SORT_LABELS: Record<RecipeSort, string> = { recentes: "Mais recentes", avaliadas: "Mais bem avaliadas" }
export const RECIPE_RATING_FILTERS = ["qualquer", "sem", "3", "4", "5"] as const
export type RecipeRatingFilter = (typeof RECIPE_RATING_FILTERS)[number]
export const RECIPE_RATING_FILTER_LABELS: Record<RecipeRatingFilter, string> = { qualquer: "Qualquer", sem: "Sem nota", "3": "3+", "4": "4+", "5": "5" }

export const RECIPE_VERSION_ORIGINS = ["gerada", "ajuste", "restaurada"] as const
export type RecipeVersionOrigin = (typeof RECIPE_VERSION_ORIGINS)[number]

export const RECIPE_MESSAGES = {
    agentUnavailable: "O Agente Chef está indisponível no momento. Fale com quem administra o FomIA.",
    generationFailed: "O chef não conseguiu montar uma receita consistente. Tente de novo.",
    generationBusy: "Já há uma receita sendo preparada. Aguarde terminar.",
    busyHint: "Aguarde: o chef está preparando uma receita.",
    cannotGenerate: "Não foi possível gerar",
    generating: "Gerando…",
    adjusting: "O chef está ajustando a receita…",
    adjustFailed: "Não foi possível ajustar a receita. A versão atual continua valendo.",
    accessLost: "Você não tem mais acesso a esta receita.",
    recipeChanged: "A receita mudou em outra aba. Ela foi recarregada; confira e tente de novo.",
    recipeGone: "Esta receita não está mais no seu livro.",
    pantryChanged: "A despensa mudou enquanto você conferia. Os valores foram atualizados; confira de novo.",
    generationNotFailed: "Só é possível repetir ou descartar um pedido que falhou.",
    adjustBusyRestore: "Aguarde o ajuste em andamento terminar para restaurar uma versão.",
    emptyBook: "Peça sua primeira receita ao chef",
    emptyBookHint: "Conte o que você está com vontade de comer, ou envie sem texto e o chef escolhe a partir da sua despensa.",
    noResults: "Nenhuma receita encontrada",
    readOnly: "Somente leitura: você não tem permissão para editar.",
} as const

export const deleteRecipeQuestion = (titulo: string) => `Excluir ${titulo} do seu livro de receitas?`
export const recipeReadyMessage = (titulo: string) => `Receita pronta: ${titulo}`
