/**
 * Constantes da Minha despensa (módulo PURO: servidor e navegador).
 */

/**
 * Tipo da embalagem (lista fechada): a `quantidade` do item é o número delas. "granel" é o produto vendido por peso ou
 * volume, sem embalagem contável.
 */
export const PANTRY_PACKAGE_TYPES = ["unidade", "pacote", "caixa", "lata", "garrafa", "pote", "saco", "sache", "frasco", "bandeja", "granel"] as const
export type PantryPackageType = (typeof PANTRY_PACKAGE_TYPES)[number]

export const PANTRY_PACKAGE_LABELS: Record<PantryPackageType, { singular: string; plural: string }> = {
    unidade: { singular: "unidade", plural: "unidades" },
    pacote: { singular: "pacote", plural: "pacotes" },
    caixa: { singular: "caixa", plural: "caixas" },
    lata: { singular: "lata", plural: "latas" },
    garrafa: { singular: "garrafa", plural: "garrafas" },
    pote: { singular: "pote", plural: "potes" },
    saco: { singular: "saco", plural: "sacos" },
    sache: { singular: "sachê", plural: "sachês" },
    frasco: { singular: "frasco", plural: "frascos" },
    bandeja: { singular: "bandeja", plural: "bandejas" },
    granel: { singular: "porção a granel", plural: "porções a granel" },
}

/** Unidade do conteúdo de UMA embalagem (lista fechada). "unidade" = contagem dentro da embalagem (12 ovos). */
export const PANTRY_CONTENT_UNITS = ["mg", "g", "kg", "ml", "l", "unidade"] as const
export type PantryContentUnit = (typeof PANTRY_CONTENT_UNITS)[number]

export const PANTRY_CONTENT_UNIT_LABELS: Record<PantryContentUnit, string> = { mg: "mg", g: "g", kg: "kg", ml: "ml", l: "L", unidade: "unidade" }

/** Unidades do formato antigo (antes da FOM-3: `quantidade` + `unidade`), lidas só pela migração. */
export const LEGACY_PANTRY_UNITS = ["unidade", "g", "kg", "ml", "l"] as const
export type LegacyPantryUnit = (typeof LEGACY_PANTRY_UNITS)[number]

/** Tipo de foto do envio. */
export const PANTRY_PHOTO_KINDS = ["nota", "embalagem"] as const
export type PantryPhotoKind = (typeof PANTRY_PHOTO_KINDS)[number]

/** Papel de uma foto do produto escaneado (as duas são do tipo `embalagem`). */
export const PANTRY_SCAN_PHOTO_ROLES = ["embalagem", "rotulo"] as const
export type PantryScanPhotoRole = (typeof PANTRY_SCAN_PHOTO_ROLES)[number]

/** Formatos lidos pelo escaneador (QR fica de fora: não identifica produto). */
export const PANTRY_BARCODE_FORMATS = ["ean_13", "ean_8", "upc_a", "upc_e", "code_128"] as const
/** Tamanho máximo do código de barras gravado (o mesmo do item). */
export const PANTRY_BARCODE_MAX_LENGTH = 40

/** Formatos aceitos (JPG, PNG, WEBP e HEIC/HEIF), enviados ao modelo como vieram. */
export const PANTRY_PHOTO_MIME_TYPES = ["image/jpeg", "image/png", "image/webp", "image/heic", "image/heif"] as const
export const PANTRY_PHOTO_ACCEPT = [...PANTRY_PHOTO_MIME_TYPES, ".jpg", ".jpeg", ".png", ".webp", ".heic", ".heif"].join(",")
export const PANTRY_PHOTO_MAX_BYTES = 10 * 1024 * 1024
/**
 * Foto do item salvo (capa, FOM-11): só formatos que todo navegador mostra. HEIC fica de fora (no Chrome a capa viraria o
 * ícone); sem `image/heic` no `accept`, o iOS converte a foto da galeria para JPEG.
 */
export const PANTRY_ITEM_PHOTO_MIME_TYPES = ["image/jpeg", "image/png", "image/webp"] as const

/** Extensão do arquivo pelo tipo (a chave no Storage). */
export const PANTRY_PHOTO_EXTENSIONS: Record<(typeof PANTRY_PHOTO_MIME_TYPES)[number], string> = {
    "image/jpeg": "jpg",
    "image/png": "png",
    "image/webp": "webp",
    "image/heic": "heic",
    "image/heif": "heif",
}

/** Envio parado em `processando` por mais que isso vira `erro`. */
export const PANTRY_PROCESSING_TIMEOUT_MS = 15 * 60_000
/** Envios abandonados (rascunho, conferência ou erro) são descartados depois disso. */
export const PANTRY_SUBMISSION_TTL_MS = 7 * 24 * 60 * 60_000
/** Itens da despensa mandados ao agente (só nomes e categorias), do mais recente. */
export const PANTRY_PROMPT_ITEMS_LIMIT = 300
/** Texto livre do envio. */
export const PANTRY_TEXT_MAX_LENGTH = 4000

/** Agente e configuração (hub "Agentes"). */
export const PANTRY_AGENT_ID = "agente-de-despensa"
export const PANTRY_AGENT_LABEL = "Agente de Despensa"
export const PANTRY_AGENT_SETTINGS_KEY = "despensa"

/** Evento em `private-user-{id}` quando o envio muda (payload `{ id, status }`). */
export const PANTRY_SUBMISSION_EVENT = "despensa-envio-atualizado"

export const PANTRY_MESSAGES = {
    agentUnavailable: "O cadastro por IA ainda não foi configurado. Fale com o administrador.",
    readFailed: "Não foi possível ler o envio.",
    noItems: "Nenhum item identificado. Tente outra foto ou descreva o item.",
    notOnReceipt: "Não está na nota",
    outOfStock: "Em falta",
    unknownModality: "Não sabemos se este modelo lê imagens. Faça um envio com foto para conferir.",
    emptySubmission: "Escreva os itens ou adicione uma foto antes de enviar.",
    photoTooLarge: "A foto passa de 10 MB.",
    photoInvalidType: "Formato não aceito. Use JPG, PNG, WEBP ou HEIC.",
    itemPhotoInvalidType: "Formato não aceito para a foto do produto. Use JPG, PNG ou WEBP.",
    outdatedClient: "A tela está desatualizada. Recarregue a página e ajuste a quantidade de novo.",
    scannedItemRequired: "Marque qual item é o produto escaneado.",
    invalidBarcode: "Código inválido",
    itemGone: "Este item não está mais na despensa.",
} as const

/** Outro produto escaneado ainda espera no envio (409 `SCAN_PENDING`). */
export const scanPendingMessage = (codigo: string) => `Termine o produto ${codigo} antes de escanear outro desconhecido.`

/** Aviso da conferência para um item que vai somar com outro. */
export const willMergeMessage = (nome: string, resumo: string) => `Será somado a ${nome} (${resumo})`
/** Mesmo código de barras com embalagem diferente: vale a já cadastrada. */
export const divergentPackagingMessage = (nome: string, embalagem: string) => `Mesmo código de barras de ${nome}: vale a embalagem já cadastrada (${embalagem}).`
export const removeItemQuestion = (nome: string) => `Remover ${nome} da sua despensa?`
/** Confirmação de remover a capa no painel do item. */
export const removeItemPhotoQuestion = (nome: string) => `Remover esta foto de ${nome}?`
/** Aviso da foto recusada na triagem (tipo ou tamanho), no envio e no painel do item. */
export const photoRejectionMessage = (file: File, reason: "type" | "size", invalidType: string = PANTRY_MESSAGES.photoInvalidType) => `${file.name}: ${reason === "size" ? PANTRY_MESSAGES.photoTooLarge : invalidType}`
