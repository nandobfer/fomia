import type { PantryPhotoKind, PantryUnit } from "./constants"
import type { Nutrition, NutritionExtra, ReviewItem } from "./schemas"

/** Item salvo, como a tela recebe (sem as chaves do Storage: as fotos vêm pela rota própria). */
export interface PantryItemDto {
    id: string
    nome: string
    quantidade: number
    unidade: PantryUnit
    categorias: string[]
    marca: string | null
    codigoBarras: string | null
    nutricional: Nutrition
    nutricionalExtra: NutritionExtra[]
    fotos: string[]
    updatedAt: string
}

export type PantrySubmissionStatusDto = "rascunho" | "processando" | "conferencia" | "erro"

export interface PantrySubmissionPhotoDto {
    id: string
    tipo: PantryPhotoKind
    nome: string
    mediaType: string
}

export interface PantrySubmissionDto {
    id: string
    /** Revisão mostrada (volta em salvar e cancelar). */
    revisao: number
    status: PantrySubmissionStatusDto
    texto: string
    fotos: PantrySubmissionPhotoDto[]
    propostas: ReviewItem[]
    semItens: boolean
    erro: string | null
}

export interface PantrySaveResultDto {
    criados: number
    somados: number
}

export interface PantryAgentAvailabilityDto {
    disponivel: boolean
}
