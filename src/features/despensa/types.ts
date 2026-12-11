import type { PantryContentUnit, PantryPackageType, PantryPhotoKind, PantryScanPhotoRole } from "./constants"
import type { Nutrition, NutritionExtra, ReviewItem } from "./schemas"

/** Item salvo, como a tela recebe (sem as chaves do Storage: as fotos vêm pela rota própria). */
export interface PantryItemDto {
    id: string
    nome: string
    /** Número de embalagens (0 = em falta). */
    quantidade: number
    embalagem: PantryPackageType
    /** Conteúdo de UMA embalagem (valor e unidade juntos, ou os dois `null`). */
    conteudoValor: number | null
    conteudoUnidade: PantryContentUnit | null
    categorias: string[]
    marca: string | null
    codigoBarras: string | null
    nutricional: Nutrition
    nutricionalExtra: NutritionExtra[]
    fotos: string[]
    /**
     * Versão do item (sobe a cada gravação; item antigo sem ela = 0): a tela só troca a cópia em cache por uma resposta
     * de versão igual ou maior, então uma resposta atrasada nunca desfaz uma gravação mais nova.
     */
    versao: number
    updatedAt: string
}

export type PantrySubmissionStatusDto = "rascunho" | "processando" | "conferencia" | "erro"

export interface PantrySubmissionPhotoDto {
    id: string
    tipo: PantryPhotoKind
    nome: string
    mediaType: string
    /** Só nas fotos do produto escaneado. */
    papel: PantryScanPhotoRole | null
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
    /** Produto escaneado que entrou neste envio (escaneador). */
    escaneado: { codigo: string } | null
}

export interface PantrySaveResultDto {
    criados: number
    somados: number
}

export interface PantryAgentAvailabilityDto {
    disponivel: boolean
}
