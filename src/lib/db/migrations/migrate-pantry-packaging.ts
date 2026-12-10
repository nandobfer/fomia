import type { ClientSession } from "mongoose"
import { legacyToPackaging } from "@/features/despensa/legacy"
import { mergeInto, type MergeableItem } from "@/features/despensa/merge"
import { normalizeName, uniqueCategories } from "@/features/despensa/normalize"
import { EMPTY_NUTRITION } from "@/features/despensa/schemas"
import { isStorableQuantity } from "@/features/despensa/units"
import { flushPendingAudits, queueAudit } from "@/lib/audit/pending"
import { AppMigration, type IAppMigration } from "@/lib/db/models/AppMigration"
import { PANTRY_BARCODE_INDEX_FILTER, PANTRY_BARCODE_INDEX_KEYS, PANTRY_BARCODE_UNIQUE_INDEX, PantryItem, type IPantryItem, type IPantryPhoto } from "@/lib/db/models/PantryItem"
import { PantrySubmission, type IPantrySubmission } from "@/lib/db/models/PantrySubmission"
import { withMigrationTransaction } from "@/lib/db/transaction"
import { logger } from "@/lib/logger"

/**
 * FOM-3: o item da despensa deixa o par `quantidade` + `unidade` e passa a ter embalagens × conteúdo, com o código de
 * barras único por pessoa. Roda a cada subida e é idempotente (cada passo só pega o que ainda está no formato antigo):
 *
 * 1. itens sem `embalagem` são convertidos por `legacyToPackaging` (g, kg, ml ou L viram 1 unidade com esse conteúdo);
 * 2. código de barras vazio vira `null`;
 * 3. propostas de conferências abertas no formato antigo são convertidas (a `revisao` sobe: a aba antiga recebe 409);
 * 4. sem o índice único ainda: itens repetidos da mesma pessoa com o mesmo código são somados no mais antigo
 *    (`mergeInto`) e o índice único parcial é criado e conferido;
 * 5. o índice antigo (não único) com as mesmas chaves é removido depois.
 *
 * Cada mudança é uma transação que grava junto a auditoria pendente (`queueAudit`, publicada em `audit_logs` por
 * `flushPendingAudits`) e o contador em `app_migrations`: uma falha no meio não perde o evento nem a contagem, e a
 * retomada continua de onde parou. Qualquer falha sobe até o `dbConnect()`: o app não atende com o esquema pela metade.
 */

export const PANTRY_PACKAGING_MIGRATION = "pantry-packaging-v1"
const AUDIT_ENTITY = "ItemDespensa"

/** Contagens acumuladas da migração (todas as execuções), em `app_migrations.resultado`. */
export interface PantryPackagingResult {
    /** Itens convertidos do formato antigo. */
    migrados: number
    /** Itens que já estavam no formato novo quando a migração rodou pela primeira vez. */
    mantidos: number
    /** Itens repetidos (mesmo código) somados em outro e apagados. */
    mesclados: number
    /** Conferências abertas com propostas convertidas. */
    propostasConvertidas: number
    codigosVazios: number
}
type Counter = Exclude<keyof PantryPackagingResult, "mantidos">

type LegacyFields = { unidade?: string | null }

/** Erros do servidor que significam "já não existe" (outra instância removeu antes): contam como sucesso. */
const INDEX_NOT_FOUND = 27
const NAMESPACE_NOT_FOUND = 26
const DUPLICATE_KEY = 11000
const codeOf = (error: unknown) => (typeof error === "object" && error !== null ? (error as { code?: unknown }).code : undefined)

/** O contador sobe na MESMA transação da mudança: a retomada depois de uma falha não perde nem repete a contagem. */
const count = (counter: Counter, by: number, session: ClientSession) => AppMigration.updateOne({ nome: PANTRY_PACKAGING_MIGRATION }, { $inc: { [`resultado.${counter}`]: by } }, { session })

/**
 * Abre o registro na primeira execução, com os itens que já estavam no formato novo (`mantidos`). Esta migração roda
 * antes de `ensure-app-indexes`: o índice único do nome em `app_migrations` é garantido aqui antes do upsert (só ele,
 * não o do código de barras), então duas instâncias na primeira subida nunca criam dois registros. Quem perde a
 * corrida (E11000) relê o registro do vencedor.
 */
async function openRecord(): Promise<void> {
    await AppMigration.createIndexes()
    if (await AppMigration.exists({ nome: PANTRY_PACKAGING_MIGRATION })) return
    const mantidos = await PantryItem.countDocuments({ embalagem: { $exists: true } })
    const resultado: PantryPackagingResult = { migrados: 0, mantidos, mesclados: 0, propostasConvertidas: 0, codigosVazios: 0 }
    try {
        await AppMigration.updateOne({ nome: PANTRY_PACKAGING_MIGRATION }, { $setOnInsert: { nome: PANTRY_PACKAGING_MIGRATION, executadaEm: new Date(), resultado } }, { upsert: true })
    } catch (error) {
        if (codeOf(error) !== DUPLICATE_KEY || !(await AppMigration.exists({ nome: PANTRY_PACKAGING_MIGRATION }))) throw error
    }
}

async function migrateItems(): Promise<number> {
    const legacy = await PantryItem.find({ embalagem: { $exists: false } }).lean<(IPantryItem & LegacyFields)[]>()
    let migrados = 0
    for (const item of legacy) {
        const packaging = legacyToPackaging(item.quantidade, item.unidade)
        const changed = await withMigrationTransaction(async (session) => {
            const result = await PantryItem.updateOne({ _id: item._id, embalagem: { $exists: false } }, { $set: packaging, $unset: { unidade: "" } }, { strict: false, session })
            if (!result.modifiedCount) return false
            await queueAudit(
                {
                    chave: `MIGRAR_EMBALAGEM_DESPENSA:${String(item._id)}`,
                    userId: String(item.userId),
                    entidade: AUDIT_ENTITY,
                    entidadeId: String(item._id),
                    acao: "MIGRAR_EMBALAGEM_DESPENSA",
                    antes: { quantidade: item.quantidade, unidade: item.unidade ?? null },
                    depois: { ...packaging },
                },
                session,
            )
            await count("migrados", 1, session)
            return true
        })
        if (changed) migrados += 1
    }
    return migrados
}

async function clearEmptyBarcodes(): Promise<number> {
    return withMigrationTransaction(async (session) => {
        const result = await PantryItem.updateMany({ codigoBarras: "" }, { $set: { codigoBarras: null } }, { session })
        const changed = result.modifiedCount ?? 0
        if (changed) await count("codigosVazios", changed, session)
        return changed
    })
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
        const changed = await withMigrationTransaction(async (session) => {
            const result = await PantrySubmission.updateOne({ _id: doc._id, revisao: doc.revisao ?? 0, status: "conferencia" }, { $set: { propostas: next }, $inc: { revisao: 1 } }, { session })
            if (!result.modifiedCount) return false
            await count("propostasConvertidas", 1, session)
            return true
        })
        if (changed) converted += 1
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

/** Filtro da versão lida (itens antigos sem `versao` contam como 0). */
const versionFilter = (item: IPantryItem) => ((item.versao ?? 0) === 0 ? { $in: [0, null] } : item.versao)

/** Um item do grupo mudou entre a leitura e a gravação (ajuste, outra instância): o grupo é relido e recalculado. */
class MergeConflictError extends Error {}

/** Soma não finita: os itens ficam como estão e a subida para com o motivo (mesma regra do salvamento). */
export class MergeOverflowError extends Error {}

const MERGE_ATTEMPTS = 3

/**
 * Soma UM grupo (mesma pessoa, mesmo código) no mais antigo. O grupo é lido e recalculado DENTRO da transação, e cada
 * escrita só vale sobre a versão lida: um grupo que outra instância já mesclou vira operação sem efeito, e um ajuste
 * confirmado no meio nunca é sobrescrito pelo plano antigo. Devolve quantos itens foram apagados.
 */
async function mergeGroup(userId: IPantryItem["userId"], codigoBarras: string): Promise<number> {
    return withMigrationTransaction(async (session) => {
        const rows = await PantryItem.find({ userId, codigoBarras }, null, { session }).lean<IPantryItem[]>()
        if (rows.length < 2) return 0
        const [target, ...others] = [...rows].sort(byAge) as [IPantryItem, ...IPantryItem[]]
        const merged = others.reduce((acc, row) => mergeInto(acc, toMergeable(row)), toMergeable(target))
        if (!isStorableQuantity(merged.quantidade) || (merged.conteudoValor !== null && !isStorableQuantity(merged.conteudoValor))) {
            throw new MergeOverflowError(`A soma dos itens com o código ${codigoBarras} (pessoa ${String(userId)}) passa do maior valor aceito; nada foi alterado`)
        }
        const categorias = uniqueCategories(merged.categorias)
        const updated = await PantryItem.updateOne(
            { _id: target._id, versao: versionFilter(target) },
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
        if (!updated.matchedCount) throw new MergeConflictError()
        for (const row of others) {
            const removed = await PantryItem.deleteOne({ _id: row._id, versao: versionFilter(row) }, { session })
            if (!removed.deletedCount) throw new MergeConflictError()
        }
        await queueAudit(
            {
                chave: `MESCLAR_CODIGO_DESPENSA:${String(target._id)}:${others.map((row) => String(row._id)).sort().join(",")}`,
                userId: String(target.userId),
                entidade: AUDIT_ENTITY,
                entidadeId: String(target._id),
                acao: "MESCLAR_CODIGO_DESPENSA",
                antes: { codigoBarras: target.codigoBarras, itens: rows.map((row) => ({ id: String(row._id), quantidade: row.quantidade, embalagem: row.embalagem, conteudoValor: row.conteudoValor ?? null, conteudoUnidade: row.conteudoUnidade ?? null })) },
                depois: { quantidade: merged.quantidade, embalagem: merged.embalagem, conteudoValor: merged.conteudoValor, conteudoUnidade: merged.conteudoUnidade },
            },
            session,
        )
        await count("mesclados", others.length, session)
        return others.length
    })
}

/** Soma os repetidos (mesma pessoa, mesmo código) no mais antigo; as fotos passam para ele, nada sai do Storage. */
async function mergeDuplicateBarcodes(): Promise<number> {
    const withCode = await PantryItem.find({ codigoBarras: { $ne: null } }).lean<IPantryItem[]>()
    const groups = new Map<string, { userId: IPantryItem["userId"]; codigoBarras: string; size: number }>()
    for (const item of withCode) {
        if (typeof item.codigoBarras !== "string" || !item.codigoBarras) continue
        const key = `${String(item.userId)}:${item.codigoBarras}`
        const group = groups.get(key) ?? { userId: item.userId, codigoBarras: item.codigoBarras, size: 0 }
        group.size += 1
        groups.set(key, group)
    }
    let mesclados = 0
    for (const group of groups.values()) {
        if (group.size < 2) continue
        for (let attempt = 1; ; attempt += 1) {
            try {
                mesclados += await mergeGroup(group.userId, group.codigoBarras)
                break
            } catch (error) {
                if (error instanceof MergeConflictError && attempt < MERGE_ATTEMPTS) continue
                throw error
            }
        }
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

/**
 * Roda a migração e devolve as contagens ACUMULADAS (gravadas junto de cada mudança): a retomada depois de uma falha
 * soma ao que a execução interrompida já tinha feito, em vez de contar os convertidos como "mantidos".
 */
export async function migratePantryPackaging(): Promise<PantryPackagingResult> {
    // Auditorias que uma execução anterior gravou mas não publicou.
    await flushPendingAudits()
    await openRecord()
    const execucao = {
        migrados: await migrateItems(),
        codigosVazios: await clearEmptyBarcodes(),
        propostasConvertidas: await convertOpenReviews(),
        mesclados: await ensureBarcodeIndex(),
    }
    await flushPendingAudits()
    await AppMigration.updateOne({ nome: PANTRY_PACKAGING_MIGRATION }, { $set: { executadaEm: new Date() } })
    const record = await AppMigration.findOne({ nome: PANTRY_PACKAGING_MIGRATION }).lean<IAppMigration>()
    const resultado = { migrados: 0, mantidos: 0, mesclados: 0, propostasConvertidas: 0, codigosVazios: 0, ...(record?.resultado ?? {}) } as PantryPackagingResult
    logger.info({ migration: PANTRY_PACKAGING_MIGRATION, ...resultado, execucao }, "[despensa] Migração de embalagens")
    return resultado
}
