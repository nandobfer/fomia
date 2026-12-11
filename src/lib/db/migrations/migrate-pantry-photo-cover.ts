import type { Types } from "mongoose"
import { withCover } from "@/features/despensa/photos"
import { PantryItem, type IPantryItem } from "@/lib/db/models/PantryItem"
import { PantrySubmission } from "@/lib/db/models/PantrySubmission"
import { logger } from "@/lib/logger"

export const MIGRATE_PANTRY_PHOTO_COVER = "migrate-pantry-photo-cover"

/** Envio gravado antes da FOM-10 (escaneador): o código e o papel das fotos não existem mais no esquema. */
interface LegacySubmissionRow {
    _id: Types.ObjectId
    codigoEscaneado?: unknown
    fotos?: (Record<string, unknown> & { papel?: unknown })[]
}

/**
 * FOM-10, idempotente (roda a cada subida; a segunda execução não muda nada):
 * 1. item com fotos e sem capa marcada: a primeira foto vira a capa (a regra de antes era "a primeira é a capa");
 * 2. item sem a lista de nomes da nota ganha a lista vazia;
 * 3. envios abertos perdem o código e o papel das fotos do escaneador (removido na FOM-10).
 *
 * Qualquer falha sobe até o `dbConnect()`: o app não atende com o esquema pela metade.
 */
export async function migratePantryPhotoCover(): Promise<{ capas: number; nomesNota: number; envios: number }> {
    let capas = 0
    let nomesNota = 0
    const items = await PantryItem.find({}).lean<IPantryItem[]>()
    for (const item of items) {
        const fotos = item.fotos ?? []
        const set: Record<string, unknown> = {}
        if (fotos.length && fotos.filter((foto) => foto.capa === true).length !== 1) set.fotos = withCover(fotos).map((foto) => ({ id: foto.id, key: foto.key, mediaType: foto.mediaType, capa: Boolean(foto.capa) }))
        if (!Array.isArray(item.nomesNota)) Object.assign(set, { nomesNota: [], nomesNotaNormalizados: [] })
        if (!Object.keys(set).length) continue
        await PantryItem.updateOne({ _id: item._id }, { $set: set })
        if (set.fotos) capas += 1
        if (set.nomesNota) nomesNota += 1
    }
    let envios = 0
    const rows = await PantrySubmission.find({}).lean<LegacySubmissionRow[]>()
    for (const row of rows) {
        const legacyPhotos = (row.fotos ?? []).some((foto) => foto.papel !== undefined)
        if (row.codigoEscaneado === undefined && !legacyPhotos) continue
        const fotos = (row.fotos ?? []).map((foto) => {
            const rest = { ...foto }
            delete rest.papel
            return rest
        })
        await PantrySubmission.updateOne({ _id: row._id }, { $unset: { codigoEscaneado: "" }, $set: { fotos } }, { strict: false })
        envios += 1
    }
    logger.info({ migracao: MIGRATE_PANTRY_PHOTO_COVER, capas, nomesNota, envios }, "[despensa] Capas e nomes da nota das fotos migrados")
    return { capas, nomesNota, envios }
}
