import type { Types } from "mongoose"
import { legacyToPackaging } from "@/features/despensa/legacy"
import { mergeInto, type MergeableItem } from "@/features/despensa/merge"
import { normalizeName, uniqueCategories } from "@/features/despensa/normalize"
import { EMPTY_NUTRITION } from "@/features/despensa/schemas"
import { recordAudit } from "@/lib/audit/record"
import { AppMigration } from "@/lib/db/models/AppMigration"
import { PANTRY_BARCODE_INDEX_FILTER, PANTRY_BARCODE_INDEX_KEYS, PANTRY_BARCODE_UNIQUE_INDEX, PantryItem, type IPantryItem, type IPantryPhoto } from "@/lib/db/models/PantryItem"
import { PantrySubmission, type IPantrySubmission } from "@/lib/db/models/PantrySubmission"
import { withMigrationTransaction } from "@/lib/db/transaction"
import { logger } from "@/lib/logger"

/**
 * FOM-3: o item da despensa deixa o par `quantidade` + `unidade` e passa a ter embalagens × conteúdo, com o código de
 * barras único por pessoa. Roda a cada subida e é idempotente (cada passo só pega o que ainda está no formato antigo):
 *
 * 1. itens sem `embalagem` são convertidos por `legacyToPackaging` (g, kg, ml ou L viram 1 unidade com esse conteúdo),
 *    um a um e com auditoria `MIGRAR_EMBALAGEM_DESPENSA`;
 * 2. código de barras vazio vira `null`;
 * 3. propostas de conferências abertas no formato antigo são convertidas (a `revisao` sobe: a aba antiga recebe 409);
 * 4. sem o índice único ainda: itens repetidos da mesma pessoa com o mesmo código são somados no mais antigo
 *    (`mergeInto`, numa transação, auditoria `MESCLAR_CODIGO_DESPENSA`) e o índice único parcial é criado e conferido;
 * 5. o índice antigo (não único) com as mesmas chaves é removido depois.
 *
 * Qualquer falha sobe até o `dbConnect()`: o app não atende com o esquema pela metade.
 */

export const PANTRY_PACKAGING_MIGRATION = "pantry-packaging-v1"
const AUDIT_ENTITY = "ItemDespensa"

export interface PantryPackagingResult {
    /** Itens convertidos nesta execução. */
    migrados: number
    /** Itens que já estavam no formato novo. */
    mantidos: number
    /** Itens repetidos (mesmo código) somados em outro e apagados. */
    mesclados: number
    /** Conferências abertas com propostas convertidas. */
    propostasConvertidas: number
    codigosVazios: number
}

type LegacyFields = { unidade?: string | null }

/** Erros do servidor que significam "já não existe" (outra instância removeu antes): contam como sucesso. */
const INDEX_NOT_FOUND = 27
const NAMESPACE_NOT_FOUND = 26
const codeOf = (error: unknown) => (typeof error === "object" && error !== null ? (error as { code?: unknown }).code : undefined)

async function migrateItems(): Promise<number> {
    const legacy = await PantryItem.find({ embalagem: { $exists: false } }).lean<(IPantryItem & LegacyFields)[]>()
    let migrados = 0
    for (const item of legacy) {
        const packaging = legacyToPackaging(item.quantidade, item.unidade)
        const result = await PantryItem.updateOne({ _id: item._id, embalagem: { $exists: false } }, { $set: packaging, $unset: { unidade: "" } }, { strict: false })
        if (!result.modifiedCount) continue
        migrados += 1
        await recordAudit({
            userId: String(item.userId),
            entidade: AUDIT_ENTITY,
            entidadeId: String(item._id),
            acao: "MIGRAR_EMBALAGEM_DESPENSA",
            antes: { quantidade: item.quantidade, unidade: item.unidade ?? null },
            depois: { ...packaging },
        })
    }
    return migrados
}

async function convertOpenReviews(): Promise<number> {
    const open = await PantrySubmission.find({ status: "conferencia" }).lean<IPantrySubmission[]>()
    let converted = 0
    for (const doc of open) {
        const propostas = doc.propostas ?? []
        if (!propostas.some((row) => !("embalagem" in row))) continue
        const next = propostas.map((row) => {
            if ("embalagem" in row) return row
            const { unidade, ...rest } = row as Record<string, unknown> & LegacyFields
            return { ...rest, ...legacyToPackaging(Number(rest.quantidade), unidade) }
        })
        const result = await PantrySubmission.updateOne({ _id: doc._id, revisao: doc.revisao ?? 0, status: "conferencia" }, { $set: { propostas: next }, $inc: { revisao: 1 } })
        if (result.modifiedCount) converted += 1
    }
    return converted
}

type MigrationPhoto = IPantryPhoto
const toMergeable = (item: IPantryItem): MergeableItem<MigrationPhoto> => ({
    nome: item.nome,
    quantidade: item.quantidade,
    embalagem: item.embalagem,
    conteudoValor: item.conteudoValor ?? null,
    conteudoUnidade: item.conteudoUnidade ?? null,
    categorias: item.categorias ?? [],
    marca: item.marca ?? null,
    codigoBarras: item.codigoBarras ?? null,
    nutricional: { ...EMPTY_NUTRITION, ...(item.nutricional ?? {}) },
    nutricionalExtra: (item.nutricionalExtra ?? []).map(({ nome, valor, unidade }) => ({ nome, valor, unidade })),
    fotos: (item.fotos ?? []).map(({ id, key, mediaType }) => ({ id, key, mediaType })),
})

const byAge = (a: IPantryItem, b: IPantryItem) => new Date(a.createdAt ?? 0).getTime() - new Date(b.createdAt ?? 0).getTime() || String(a._id).localeCompare(String(b._id))

/** Soma os repetidos (mesma pessoa, mesmo código) no mais antigo; as fotos passam para ele, nada sai do Storage. */
async function mergeDuplicateBarcodes(): Promise<number> {
    const withCode = await PantryItem.find({ codigoBarras: { $ne: null } }).lean<IPantryItem[]>()
    const groups = new Map<string, IPantryItem[]>()
    for (const item of withCode) {
        if (typeof item.codigoBarras !== "string" || !item.codigoBarras) continue
        const key = `${String(item.userId)}:${item.codigoBarras}`
        groups.set(key, [...(groups.get(key) ?? []), item])
    }
    let mesclados = 0
    for (const rows of groups.values()) {
        if (rows.length < 2) continue
        const [target, ...others] = [...rows].sort(byAge) as [IPantryItem, ...IPantryItem[]]
        const merged = others.reduce((acc, row) => mergeInto(acc, toMergeable(row)), toMergeable(target))
        const categorias = uniqueCategories(merged.categorias)
        const otherIds: Types.ObjectId[] = others.map((row) => row._id)
        await withMigrationTransaction(async (session) => {
            await PantryItem.updateOne(
                { _id: target._id },
                {
                    $set: {
                        quantidade: merged.quantidade,
                        embalagem: merged.embalagem,
                        conteudoValor: merged.conteudoValor,
                        conteudoUnidade: merged.conteudoUnidade,
                        marca: merged.marca,
                        categorias,
                        categoriasNormalizadas: categorias.map(normalizeName),
                        nutricional: merged.nutricional,
                        nutricionalExtra: merged.nutricionalExtra,
                        fotos: merged.fotos,
                    },
                    $inc: { versao: 1 },
                },
                { session },
            )
            await PantryItem.deleteMany({ _id: { $in: otherIds } }, { session })
        })
        mesclados += others.length
        await recordAudit({
            userId: String(target.userId),
            entidade: AUDIT_ENTITY,
            entidadeId: String(target._id),
            acao: "MESCLAR_CODIGO_DESPENSA",
            antes: { codigoBarras: target.codigoBarras, itens: rows.map((row) => ({ id: String(row._id), quantidade: row.quantidade })) },
            depois: { quantidade: merged.quantidade, embalagem: merged.embalagem, conteudoValor: merged.conteudoValor, conteudoUnidade: merged.conteudoUnidade },
        })
    }
    return mesclados
}

interface IndexInfo {
    name?: string
    key: Record<string, unknown>
    unique?: boolean
    partialFilterExpression?: unknown
}

/** Índices da coleção; coleção que ainda não existe = nenhum índice. Qualquer outro erro sobe. */
async function listIndexes(): Promise<IndexInfo[]> {
    try {
        return (await PantryItem.collection.indexes()) as IndexInfo[]
    } catch (error) {
        if (codeOf(error) === NAMESPACE_NOT_FOUND) return []
        throw error
    }
}

const sameKeys = (key: Record<string, unknown>) => {
    const entries = Object.entries(key)
    const expected = Object.entries(PANTRY_BARCODE_INDEX_KEYS)
    return entries.length === expected.length && expected.every(([name, dir], index) => entries[index]?.[0] === name && Number(entries[index]?.[1]) === dir)
}

const isUniqueBarcodeIndex = (index: IndexInfo) => index.name === PANTRY_BARCODE_UNIQUE_INDEX && sameKeys(index.key) && index.unique === true && JSON.stringify(index.partialFilterExpression) === JSON.stringify(PANTRY_BARCODE_INDEX_FILTER)

/** Cria o índice único (somando os repetidos antes) e só depois remove o antigo; devolve quantos itens foram mesclados. */
async function ensureBarcodeIndex(): Promise<number> {
    const before = await listIndexes()
    let mesclados = 0
    const current = before.find((index) => index.name === PANTRY_BARCODE_UNIQUE_INDEX)
    if (current && !isUniqueBarcodeIndex(current)) throw new Error(`Índice ${PANTRY_BARCODE_UNIQUE_INDEX} existe com outra definição`)
    if (!current) {
        mesclados = await mergeDuplicateBarcodes()
        await PantryItem.collection.createIndex(PANTRY_BARCODE_INDEX_KEYS, { name: PANTRY_BARCODE_UNIQUE_INDEX, unique: true, partialFilterExpression: PANTRY_BARCODE_INDEX_FILTER })
        const created = (await listIndexes()).find((index) => index.name === PANTRY_BARCODE_UNIQUE_INDEX)
        if (!created || !isUniqueBarcodeIndex(created)) throw new Error(`Índice ${PANTRY_BARCODE_UNIQUE_INDEX} não foi confirmado depois de criado`)
    }
    // O antigo: mesmas chaves, sem unicidade nem filtro. Só sai com o novo confirmado.
    const legacy = (await listIndexes()).filter((index) => index.name && index.name !== PANTRY_BARCODE_UNIQUE_INDEX && sameKeys(index.key) && !index.unique && !index.partialFilterExpression)
    for (const index of legacy) {
        try {
            await PantryItem.collection.dropIndex(index.name!)
        } catch (error) {
            if (codeOf(error) !== INDEX_NOT_FOUND && codeOf(error) !== NAMESPACE_NOT_FOUND) throw error
        }
    }
    return mesclados
}

export async function migratePantryPackaging(): Promise<PantryPackagingResult> {
    // Contados antes da soma dos repetidos (que apaga itens): `mantidos` = os que já estavam no formato novo.
    const total = await PantryItem.countDocuments({})
    const migrados = await migrateItems()
    const vazios = await PantryItem.updateMany({ codigoBarras: "" }, { $set: { codigoBarras: null } })
    const propostasConvertidas = await convertOpenReviews()
    const mesclados = await ensureBarcodeIndex()
    const result: PantryPackagingResult = { migrados, mantidos: total - migrados, mesclados, propostasConvertidas, codigosVazios: vazios.modifiedCount ?? 0 }
    const changed = migrados + mesclados + propostasConvertidas + result.codigosVazios > 0
    const now = new Date()
    // O registro guarda a execução que mudou algo; as seguintes (nada a fazer) não apagam esse resultado.
    await AppMigration.updateOne(
        { nome: PANTRY_PACKAGING_MIGRATION },
        changed ? { $set: { executadaEm: now, resultado: { ...result } }, $setOnInsert: { nome: PANTRY_PACKAGING_MIGRATION } } : { $setOnInsert: { nome: PANTRY_PACKAGING_MIGRATION, executadaEm: now, resultado: { ...result } } },
        { upsert: true },
    )
    logger.info({ migration: PANTRY_PACKAGING_MIGRATION, ...result }, "[despensa] Migração de embalagens")
    return result
}
