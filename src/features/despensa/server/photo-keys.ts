import { DomainError } from "@/lib/api/route"
import { PANTRY_MESSAGES, PANTRY_PHOTO_EXTENSIONS, PANTRY_PHOTO_MAX_BYTES, PANTRY_PHOTO_MIME_TYPES } from "../constants"

/**
 * Regras comuns das fotos da despensa (SOMENTE servidor): a triagem de tipo e tamanho e as chaves no Storage, usadas
 * pelo envio à IA e pela foto do item salvo.
 */

export function validatePhoto(file: { type: string; size: number }): void {
    if (!(PANTRY_PHOTO_MIME_TYPES as readonly string[]).includes(file.type)) throw new DomainError(400, PANTRY_MESSAGES.photoInvalidType, "PHOTO_INVALID_TYPE")
    if (file.size <= 0 || file.size > PANTRY_PHOTO_MAX_BYTES) throw new DomainError(400, PANTRY_MESSAGES.photoTooLarge, "PHOTO_TOO_LARGE")
}

const extensionOf = (mediaType: string) => PANTRY_PHOTO_EXTENSIONS[mediaType as keyof typeof PANTRY_PHOTO_EXTENSIONS] ?? "jpg"
export const submissionPhotoKey = (userId: string, submissionId: string, photoId: string, mediaType: string) => `despensa/${userId}/envios/${submissionId}/${photoId}.${extensionOf(mediaType)}`
/** Chave da foto no item; `token` é da tentativa de salvamento (dois salvamentos concorrentes nunca dividem a chave). */
export const itemPhotoKey = (userId: string, itemId: string, photoId: string, mediaType: string, token: string) => `despensa/${userId}/itens/${itemId}/${photoId}-${token}.${extensionOf(mediaType)}`
