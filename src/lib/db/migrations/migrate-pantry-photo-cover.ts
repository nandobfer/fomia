import type { Types } from "mongoose"
import { withCover } from "@/features/despensa/photos"
import { PantryItem, type IPantryItem } from "@/lib/db/models/PantryItem"
import { PantrySubmission } from "@/lib/db/models/PantrySubmission"
import { logger } from "@/lib/logger"

export const MIGRATE_PANTRY_PHOTO_COVER = "migrate-pantry-photo-cover"

/** Releituras de um documento alterado entre a leitura e a escrita (outra instância já atendendo) antes de desistir. */
const MIGRATION_ATTEMPTS = 5

/** Envio gravado antes da FOM-10 (escaneador): o código e o papel das fotos não existem mais no esquema. */
interface LegacySubmissionRow {
    _id: Types.ObjectId
    revisao?: number
    codigoEscaneado?: unknown
    fotos?: (Record<string, unknown> & { papel?: unknown })[]
}

/** Filtro do contador lido: documento antigo sem ele conta como 0. */
const counterFilter = (value: number | undefined) => (value ? value : { $in: [0, null] })

/** O que muda num item: a capa (sem exatamente uma marcada) e as listas de nomes da nota (sem elas). */
function itemChanges(item: IPantryItem): Record<string, unknown> | null {
    const fotos = item.fotos ?? []
    const set: Record<string, unknown> = {}
    if (fotos.length && fotos.filter((foto) => foto.capa === true).length !== 1) set.fotos = withCover(fotos).map((foto) => ({ id: foto.id, key: foto.key, mediaType: foto.mediaType, capa: Boolean(foto.capa) }))
    if (!Array.isArray(item.nomesNota)) Object.assign(set, { nomesNota: [], nomesNotaNormalizados: [] })
    return Object.keys(set).length ? set : null
}

function submissionChanges(row: LegacySubmissionRow): { $unset: Record<string, ""> ; $set: Record<string, unknown> } | null {
    const legacyPhotos = (row.fotos ?? []).some((foto) => foto.papel !== undefined)
    if (row.codigoEscaneado === undefined && !legacyPhotos) return null
    const fotos = (row.fotos ?? []).map((foto) => {
        const rest = { ...foto }
        delete rest.papel
        return rest
    })
    return { $unset: { codigoEscaneado: "" }, $set: { fotos } }
}

/**
 * FOM-10, idempotente (roda a cada subida; a segunda execução não muda nada):
 * 1. item com fotos e sem capa marcada: a primeira foto vira a capa (a regra de antes era "a primeira é a capa");
 * 2. item sem a lista de nomes da nota ganha a lista vazia;
 * 3. envios abertos perdem o código e o papel das fotos do escaneador (removido na FOM-10).
 *
 * Cada escrita só vale sobre o estado lido (a `versao` do item, a `revisao` do envio, que toda gravação do app sobe):
 * uma foto, capa ou envio gravado no meio por outra instância já atendendo faz a migração reler e recalcular, em vez de
 * regravar a lista lida antes. Qualquer falha (inclusive conflito que não acaba) sobe até o `dbConnect()`: o app não
 * atende com o esquema pela metade.
 */
export async function migratePantryPhotoCover(): Promise<{ capas: number; nomesNota: number; envios: number }> {
    let capas = 0
    let nomesNota = 0
    const items = await PantryItem.find({}).lean<IPantryItem[]>()
    for (const first of items) {
        let item: IPantryItem | null = first
        for (let attempt = 1; item; attempt += 1) {
            const set = itemChanges(item)
            if (!set) break
            const result = await PantryItem.updateOne({ _id: item._id, versao: counterFilter(item.versao) }, { $set: set })
            if (result.matchedCount) {
                if (set.fotos) capas += 1
                if (set.nomesNota) nomesNota += 1
                break
            }
            if (attempt >= MIGRATION_ATTEMPTS) throw new Error(`[despensa] O item ${String(item._id)} mudou durante a migração ${MIGRATE_PANTRY_PHOTO_COVER} em todas as tentativas`)
            item = await PantryItem.findOne({ _id: item._id }).lean<IPantryItem>()
        }
    }
    let envios = 0
    const rows = await PantrySubmission.find({}).lean<LegacySubmissionRow[]>()
    for (const first of rows) {
        let row: LegacySubmissionRow | null = first
        for (let attempt = 1; row; attempt += 1) {
            const update = submissionChanges(row)
            if (!update) break
            const result = await PantrySubmission.updateOne({ _id: row._id, revisao: counterFilter(row.revisao) }, update, { strict: false })
            if (result.matchedCount) {
                envios += 1
                break
            }
            if (attempt >= MIGRATION_ATTEMPTS) throw new Error(`[despensa] O envio ${String(row._id)} mudou durante a migração ${MIGRATE_PANTRY_PHOTO_COVER} em todas as tentativas`)
            row = await PantrySubmission.findOne({ _id: row._id }).lean<LegacySubmissionRow>()
        }
    }
    logger.info({ migracao: MIGRATE_PANTRY_PHOTO_COVER, capas, nomesNota, envios }, "[despensa] Capas e nomes da nota das fotos migrados")
    return { capas, nomesNota, envios }
}
