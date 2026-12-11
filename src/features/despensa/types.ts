import type { PantryContentUnit, PantryPackageType, PantryPhotoKind, PantrySubmissionMode } from "./constants"
import type { Nutrition, NutritionExtra, ReviewItem } from "./schemas"

/** Foto do item salvo, como a tela recebe (a imagem vem pela rota própria). Sempre há exatamente uma capa. */
export interface PantryItemPhotoDto {
    id: string
    capa: boolean
}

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
    /** Validade lida no rótulo mais recente (`AAAA-MM-DD`). */
    validade: string | null
    /** Nomes com que o produto já apareceu nas notas (o mais recente por último). */
    nomesNota: string[]
    nutricional: Nutrition
    nutricionalExtra: NutritionExtra[]
    fotos: PantryItemPhotoDto[]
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
    /** Códigos de barras lidos no aparelho antes do upload. */
    codigos: string[]
    /** Foto do produto novo de um item da nota (chave do item no depara). */
    itemNota: string | null
}

/** Item extraído da nota (depara). `item` é a leitura convertida para o formato do item da despensa. */
export interface DeparaLineDto {
    chave: string
    /** Descrição como impressa na nota ("LEITE INT PIRACANJUBA 1L"). */
    descricao: string
    codigo: string | null
    quantidadeNota: number | null
    unidadeNota: string | null
    valor: number | null
    item: ReviewItem
}

/** Leitura do produto novo de um item da nota. `existenteId`: o código lido já é de um produto da despensa. */
export interface DeparaReadingDto {
    chave: string
    status: "processando" | "pronto" | "vazio" | "erro"
    item: ReviewItem | null
    existenteId: string | null
    /** Ids das fotos lidas: o resultado só vale enquanto as fotos do item forem essas. */
    fotos: string[]
    /** Identidade desta leitura: o produto lido (ou o vínculo vindo dela) só vale com este mesmo id. */
    id: string | null
}

export interface PantrySubmissionDto {
    id: string
    /** Revisão mostrada (volta em salvar e cancelar). */
    revisao: number
    status: PantrySubmissionStatusDto
    /** Tipo decidido ao pedir a leitura (`null` antes disso). */
    modo: PantrySubmissionMode | null
    texto: string
    fotos: PantrySubmissionPhotoDto[]
    propostas: ReviewItem[]
    /** Itens da nota (tipo `nota`, em conferência: o depara). */
    linhasNota: DeparaLineDto[]
    deparaLeituras: DeparaReadingDto[]
    semItens: boolean
    erro: string | null
}

export interface PantrySaveResultDto {
    criados: number
    somados: number
    /** Fotos que passaram do teto do produto e não foram guardadas. */
    fotosDescartadas?: number
}

export interface PantryDeparaResultDto {
    vinculados: number
    criados: number
    ignorados: number
    fotosDescartadas: number
}

export interface PantryAgentAvailabilityDto {
    disponivel: boolean
}

/** Payload do evento `despensa-envio-atualizado` (payload mínimo, sem conteúdo da pessoa). */
export interface PantrySubmissionEventDto {
    id: string
    status: PantrySubmissionStatusDto | "gravado"
    itemId?: string
    embalagens?: number
    fotosDescartadas?: number
}
