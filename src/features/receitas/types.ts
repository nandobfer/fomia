import type { PantryPackageType } from "@/features/despensa/constants"
import type { IngredientOrigin, PantryUsageLevel, RecipeVersionOrigin, RestrictionOption } from "./constants"
import type { ChefAgentSettings } from "./schemas"

/** Configuração do Agente Chef como a aba lê (com a disponibilidade agora). */
export interface ChefAgentSettingsDto {
    settings: ChefAgentSettings
    isDefault: boolean
    disponivel: boolean
    motivo: string | null
}

/** Tipos das Receitas compartilhados entre servidor e navegador. */

export interface RecipeIngredient {
    id: string
    nome: string
    /** `null` = sem número ("a gosto"). */
    quantidade: number | null
    medida: string
    origem: IngredientOrigin
    /** Só na origem despensa: o item vinculado (como era na geração). */
    itemId: string | null
    nomeItem: string | null
    /** Consumo em fração da embalagem do item (ex.: 0,03 pacote). */
    consumoEmbalagens: number | null
    embalagem: PantryPackageType | null
    /** Validade do item na geração (`AAAA-MM-DD`): "vence em N dias" é calculado na exibição. */
    validade: string | null
}

export interface RecipeStep {
    numero: number
    texto: string
    /** Ids dos ingredientes usados no passo. */
    usa: string[]
}

export interface RecipeContent {
    titulo: string
    descricao: string
    porcoes: number
    tempoPreparoMin: number
    ingredientes: RecipeIngredient[]
    passos: RecipeStep[]
}

/** O pedido como foi feito (as restrições com o rótulo da época). */
export interface RecipeRequest {
    texto: string
    restricoes: RestrictionOption[]
    porcoes: number
    slider: PantryUsageLevel
    priorizarVencimento: boolean
}

export interface RecipeVersionSummaryDto {
    numero: number
    criadaEm: string
    origem: RecipeVersionOrigin
    pedidoAjuste: string | null
    restauradaDe: number | null
    oQueMudou: string | null
    titulo: string
}

export interface RecipeVersionDto extends RecipeVersionSummaryDto {
    conteudo: RecipeContent
}

export interface RecipeCardDto {
    id: string
    titulo: string
    descricao: string
    porcoes: number
    tempoPreparoMin: number
    nota: number | null
    cozinhadaVezes: number
    ultimaVezCozinhada: string | null
    restricoes: RestrictionOption[]
    createdAt: string
}

export type RecipeGenerationStatus = "processando" | "erro"

export interface RecipeGenerationDto {
    id: string
    tipo: "criar" | "ajustar"
    status: RecipeGenerationStatus
    receitaId: string | null
    erro: string | null
    pedido: RecipeRequest
    ajuste: string | null
    createdAt: string
    /** Última gravação no servidor (`updatedAt`): ordena estados da mesma geração lidos por caminhos diferentes. */
    atualizadoEm: string
}

export interface RecipeDetailDto extends RecipeCardDto {
    pedido: RecipeRequest
    versaoAtual: number
    atual: RecipeContent
    /** A versão atual (origem, "o que mudou"). */
    versao: RecipeVersionSummaryDto
    /** Todas as versões, da mais nova para a mais antiga, sem o conteúdo. */
    versoes: RecipeVersionSummaryDto[]
    /** Ajuste em andamento ou que falhou. */
    ajuste: RecipeGenerationDto | null
    /** Hora do servidor logo antes de ler o ajuste (compara com `atualizadoEm` de um pedido que o detalhe não viu). */
    lidoEm: string
}

export interface RecipeListDto {
    itens: RecipeCardDto[]
    total: number
    proximaPagina: number | null
}

export interface RecipePreferencesDto {
    restricoes: string[]
    porcoes: number
    priorizarVencimento: boolean
}

export interface RecipeOptionsDto {
    restricoes: RestrictionOption[]
    preferencias: RecipePreferencesDto
    disponivel: boolean
    motivo: string | null
}

/** Linha da conferência do "Cozinhei". */
export interface CookRowDto {
    itemId: string
    /** Nomes dos ingredientes da receita ligados ao item. */
    ingredientes: string[]
    nome: string
    sugerido: number
    embalagem: PantryPackageType | null
    /** Disponível hoje (embalagens) e a exibição ("2 pacotes de 500 g"). */
    quantidadeAtual: number | null
    exibicao: string | null
    versao: number | null
    /** O item saiu da despensa. */
    indisponivel: boolean
}

/** Conferência do "Cozinhei": a versão da receita que ela mostra (vai de volta na confirmação) e as linhas. */
export interface CookReviewDto {
    versaoAtual: number
    itens: CookRowDto[]
}

export interface CookResultDto {
    descontados: number
    indisponiveis: string[]
    cozinhadaVezes: number
    ultimaVezCozinhada: string
}

export interface RecipeGenerationEventDto {
    id: string
    status: RecipeGenerationStatus | "pronta"
    receitaId: string | null
}

export interface RecipeChangedEventDto {
    id: string
    tipo: "versao" | "nota" | "excluida" | "cozinhada"
}
