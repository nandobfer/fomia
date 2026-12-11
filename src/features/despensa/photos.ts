import { PANTRY_ITEM_PHOTOS_MAX } from "./constants"

/**
 * Fotos do produto e a capa (módulo PURO). Regra única: com fotos, sempre existe EXATAMENTE uma capa (a marcada; sem
 * nenhuma marcada, a primeira); sem fotos, nenhuma. Foto nova acrescentada não troca a capa escolhida; num produto sem
 * foto, a primeira nova vira a capa. Acima do teto as novas não entram e as atuais nunca saem.
 */

export interface CoverPhoto {
    id: string
    capa?: boolean
}

/** Exatamente uma capa: a primeira marcada ou, sem marcação, a primeira foto. */
export function withCover<T extends CoverPhoto>(fotos: readonly T[]): T[] {
    if (!fotos.length) return []
    const index = Math.max(0, fotos.findIndex((foto) => foto.capa))
    return fotos.map((foto, position) => ({ ...foto, capa: position === index }))
}

/** A capa (ou `null` sem fotos). */
export function coverOf<T extends CoverPhoto>(fotos: readonly T[]): T | null {
    return fotos.find((foto) => foto.capa) ?? fotos[0] ?? null
}

/** Acrescenta as novas (sem repetir id) mantendo a capa; as que passam do teto ficam de fora (`descartadas`). */
export function appendPhotos<T extends CoverPhoto>(existing: readonly T[], novas: readonly T[], max = PANTRY_ITEM_PHOTOS_MAX): { fotos: T[]; descartadas: number } {
    const known = new Set(existing.map((foto) => foto.id))
    const fresh: T[] = []
    for (const foto of novas) {
        if (known.has(foto.id)) continue
        known.add(foto.id)
        fresh.push(foto)
    }
    const room = Math.max(0, max - existing.length)
    const kept = fresh.slice(0, room).map((foto) => ({ ...foto, capa: false }))
    return { fotos: withCover([...existing, ...kept]), descartadas: fresh.length - kept.length }
}

/** Marca `id` como a capa; `null` quando a foto não está no produto. */
export function setCover<T extends CoverPhoto>(fotos: readonly T[], id: string): T[] | null {
    if (!fotos.some((foto) => foto.id === id)) return null
    return fotos.map((foto) => ({ ...foto, capa: foto.id === id }))
}

/** Foto nova na frente, como capa (painel do item, FOM-11). */
export function prependAsCover<T extends CoverPhoto>(fotos: readonly T[], foto: T): T[] {
    return [{ ...foto, capa: true }, ...fotos.map((row) => ({ ...row, capa: false }))]
}

/** Tira a foto; se era a capa, a próxima (a primeira que sobra) vira a capa. */
export function removePhoto<T extends CoverPhoto>(fotos: readonly T[], id: string): T[] {
    return withCover(fotos.filter((foto) => foto.id !== id))
}
