/**
 * Constantes da Minha despensa (módulo PURO: servidor e navegador).
 */

/** Unidades aceitas (lista fechada). */
export const PANTRY_UNITS = ["unidade", "g", "kg", "ml", "l"] as const
export type PantryUnit = (typeof PANTRY_UNITS)[number]

export const PANTRY_UNIT_LABELS: Record<PantryUnit, string> = { unidade: "unidade", g: "g", kg: "kg", ml: "ml", l: "L" }

/** Tipo de foto do envio. */
export const PANTRY_PHOTO_KINDS = ["nota", "embalagem"] as const
export type PantryPhotoKind = (typeof PANTRY_PHOTO_KINDS)[number]

/** Formatos aceitos (JPG, PNG, WEBP e HEIC/HEIF), enviados ao modelo como vieram. */
export const PANTRY_PHOTO_MIME_TYPES = ["image/jpeg", "image/png", "image/webp", "image/heic", "image/heif"] as const
export const PANTRY_PHOTO_ACCEPT = [...PANTRY_PHOTO_MIME_TYPES, ".jpg", ".jpeg", ".png", ".webp", ".heic", ".heif"].join(",")
export const PANTRY_PHOTO_MAX_BYTES = 10 * 1024 * 1024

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
} as const

/** Aviso da conferência para um item que vai somar com outro. */
export const willMergeMessage = (nome: string, quantidade: string, unidade: string) => `Será somado a ${nome} (${quantidade} ${unidade})`
export const removeItemQuestion = (nome: string) => `Remover ${nome} da sua despensa?`
