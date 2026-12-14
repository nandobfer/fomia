import { Types } from "mongoose"

/**
 * Modelo Mongoose em memória para os testes de serviço (sem banco): só os filtros e as atualizações que os serviços
 * usam (`$in`, `$all`, `$lt`, `$gte`, `$ne`, `$exists`, `$regex`; `sort`/`skip`/`limit` na busca; `$set`, `$unset`, `$setOnInsert`, `$push` (com `$each`/`$position`), `$pull`, `$addToSet`; `upsert`).
 */

type Doc = Record<string, unknown> & { _id: Types.ObjectId }
type Filter = Record<string, unknown>

const same = (a: unknown, b: unknown) => (a instanceof Types.ObjectId || b instanceof Types.ObjectId ? String(a) === String(b) : (a ?? null) === (b ?? null))

function matchValue(actual: unknown, expected: unknown): boolean {
    if (expected && typeof expected === "object" && !(expected instanceof Types.ObjectId) && !(expected instanceof Date) && !Array.isArray(expected)) {
        const ops = expected as Record<string, unknown>
        if ("$in" in ops) {
            const list = ops.$in as unknown[]
            return Array.isArray(actual) ? actual.some((value) => list.some((item) => same(value, item))) : list.some((item) => same(actual, item))
        }
        if ("$all" in ops) {
            const list = ops.$all as unknown[]
            return Array.isArray(actual) && list.every((item) => actual.some((value) => same(value, item)))
        }
        if ("$gte" in ops) return typeof actual === "number" && actual >= (ops.$gte as number)
        if ("$exists" in ops) return (actual !== undefined) === Boolean(ops.$exists)
        if ("$ne" in ops) return Array.isArray(actual) ? !actual.some((value) => same(value, ops.$ne)) : !same(actual, ops.$ne)
        if ("$lt" in ops) return ops.$lt instanceof Date ? actual instanceof Date && actual.getTime() < ops.$lt.getTime() : typeof actual === "number" && actual < (ops.$lt as number)
        if ("$regex" in ops) return typeof actual === "string" && new RegExp(String(ops.$regex)).test(actual)
        return Object.entries(ops).every(([key, value]) => matchValue((actual as Record<string, unknown> | undefined)?.[key], value))
    }
    if (Array.isArray(actual)) return actual.some((value) => same(value, expected))
    if (expected instanceof Date) return actual instanceof Date && actual.getTime() === expected.getTime()
    return same(actual, expected)
}

/** Caminho com ponto ("resultado.migrados"), como no MongoDB. */
const getPath = (doc: Record<string, unknown>, path: string): unknown => path.split(".").reduce<unknown>((value, key) => (value && typeof value === "object" ? (value as Record<string, unknown>)[key] : undefined), doc)
function setPath(doc: Record<string, unknown>, path: string, value: unknown) {
    const keys = path.split(".")
    let target = doc
    for (const key of keys.slice(0, -1)) {
        if (!target[key] || typeof target[key] !== "object") target[key] = {}
        target = target[key] as Record<string, unknown>
    }
    target[keys[keys.length - 1]!] = value
}

export const matches = (doc: Doc, filter: Filter) => Object.entries(filter).every(([key, value]) => matchValue(getPath(doc, key), value))

/** Cópia profunda que preserva `ObjectId` e `Date` (o `structuredClone` perde o protótipo). */
function deepClone<T>(value: T): T {
    if (value === null || typeof value !== "object" || value instanceof Types.ObjectId) return value
    if (value instanceof Date) return new Date(value.getTime()) as T
    if (value instanceof Uint8Array) return value
    if (Array.isArray(value)) return value.map(deepClone) as T
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, deepClone(item)])) as T
}

function apply(doc: Doc, update: Record<string, Record<string, unknown>>, inserting: boolean) {
    for (const [key, value] of Object.entries(update.$set ?? {})) setPath(doc, key, deepClone(value))
    for (const key of Object.keys(update.$unset ?? {})) delete doc[key]
    if (inserting) for (const [key, value] of Object.entries(update.$setOnInsert ?? {})) setPath(doc, key, deepClone(value))
    for (const [key, value] of Object.entries(update.$push ?? {})) {
        const list = [...((doc[key] as unknown[]) ?? [])]
        // `{ $each, $position }`: insere a lista na posição (sem `$position`, no fim).
        if (value && typeof value === "object" && "$each" in value) {
            const { $each, $position } = value as { $each: unknown[]; $position?: number }
            list.splice($position ?? list.length, 0, ...$each.map(deepClone))
        } else list.push(deepClone(value))
        doc[key] = list
    }
    for (const [key, value] of Object.entries(update.$inc ?? {})) setPath(doc, key, ((getPath(doc, key) as number | undefined) ?? 0) + (value as number))
    for (const [key, value] of Object.entries(update.$addToSet ?? {})) {
        const list = (doc[key] as unknown[]) ?? []
        doc[key] = list.some((item) => same(item, value)) ? list : [...list, value]
    }
    for (const [key, value] of Object.entries(update.$pull ?? {})) {
        doc[key] = ((doc[key] as unknown[]) ?? []).filter((item) => !matches(item as Doc, value as Filter))
    }
    doc.updatedAt = new Date()
}

const clone = <T>(value: T): T => deepClone(value)

/** Ordem do MongoDB para os tipos usados: `null`/ausente antes de tudo; datas, números, textos e `ObjectId`. */
function compareValues(a: unknown, b: unknown): number {
    const empty = (value: unknown) => value === null || value === undefined
    if (empty(a) || empty(b)) return empty(a) && empty(b) ? 0 : empty(a) ? -1 : 1
    const plain = (value: unknown) => (value instanceof Date ? value.getTime() : value instanceof Types.ObjectId ? String(value) : value)
    const [x, y] = [plain(a), plain(b)] as [number | string, number | string]
    return x < y ? -1 : x > y ? 1 : 0
}

/** Resultado de `find` com `sort`/`skip`/`limit` encadeáveis (sem `sort`, a ordem de inserção). */
function query(rows: Doc[]) {
    let out = rows
    const chain = {
        sort(spec?: Record<string, 1 | -1>) {
            if (spec) out = [...out].sort((a, b) => Object.entries(spec).reduce((result, [key, dir]) => result || compareValues(getPath(a, key), getPath(b, key)) * dir, 0))
            return chain
        },
        skip(count: number) {
            out = out.slice(count)
            return chain
        },
        limit(count: number) {
            out = out.slice(0, count)
            return chain
        },
        lean: async () => clone(out),
    }
    return chain
}
const lean = <T>(value: T) => ({ lean: async () => clone(value), sort: () => ({ lean: async () => clone(value) }), exec: async () => clone(value) })

/** Chave de um índice único (parcial): `null` = o documento fica fora do índice. */
export type UniqueKey = (doc: Record<string, unknown>) => string | null

const duplicateKey = () => Object.assign(new Error("E11000 duplicate key error"), { code: 11000 })

/** `unique`: índices únicos simulados; inserir ou gravar um documento que repete a chave de outro lança E11000. */
export function memoryModel(options: { unique?: UniqueKey[] } = {}) {
    const docs: Doc[] = []
    const assertUnique = (candidate: Doc, others: readonly Doc[]) => {
        for (const key of options.unique ?? []) {
            const value = key(candidate)
            if (value !== null && others.some((row) => String(row._id) !== String(candidate._id) && key(row) === value)) throw duplicateKey()
        }
    }
    /** Aplica a atualização numa cópia, confere os índices únicos e só então grava (como o banco). */
    const applyChecked = (doc: Doc, update: Record<string, Record<string, unknown>>, inserting: boolean) => {
        const next = deepClone(doc)
        apply(next, update, inserting)
        assertUnique(next, docs)
        for (const key of Object.keys(doc)) if (!(key in next)) delete doc[key]
        Object.assign(doc, next)
    }
    const model = {
        docs,
        reset: () => void docs.splice(0),
        seed(doc: Record<string, unknown>) {
            const row = { _id: new Types.ObjectId(), createdAt: new Date(), updatedAt: new Date(), ...doc } as Doc
            docs.push(row)
            return row
        },
        find: (filter: Filter = {}) => query(docs.filter((doc) => matches(doc, filter))),
        findOne: (filter: Filter) => lean(docs.find((doc) => matches(doc, filter)) ?? null),
        countDocuments: async (filter: Filter = {}) => docs.filter((doc) => matches(doc, filter)).length,
        exists: async (filter: Filter) => (docs.some((doc) => matches(doc, filter)) ? { _id: new Types.ObjectId() } : null),
        distinct: async (field: string, filter: Filter) => [...new Set(docs.filter((doc) => matches(doc, filter)).flatMap((doc) => (Array.isArray(doc[field]) ? (doc[field] as unknown[]) : [doc[field]])))],
        findOneAndUpdate: (filter: Filter, update: Record<string, Record<string, unknown>>, options: { upsert?: boolean; new?: boolean } = {}) => {
            let doc = docs.find((row) => matches(row, filter))
            const before = clone(doc ?? null)
            if (!doc && options.upsert) {
                doc = { _id: new Types.ObjectId(), createdAt: new Date() } as Doc
                applyChecked(doc, update, true)
                docs.push(doc)
                return lean(doc)
            }
            if (!doc) return lean(null)
            applyChecked(doc, update, false)
            return lean(options.new ? doc : before)
        },
        updateOne: async (filter: Filter, update: Record<string, Record<string, unknown>>, options: { upsert?: boolean } = {}) => {
            const doc = docs.find((row) => matches(row, filter))
            if (!doc) {
                if (!options.upsert) return { matchedCount: 0, modifiedCount: 0 }
                const created = { _id: new Types.ObjectId(), createdAt: new Date() } as Doc
                applyChecked(created, update, true)
                docs.push(created)
                return { matchedCount: 0, modifiedCount: 0, upsertedCount: 1 }
            }
            applyChecked(doc, update, false)
            return { matchedCount: 1, modifiedCount: 1 }
        },
        updateMany: async (filter: Filter, update: Record<string, Record<string, unknown>>) => {
            const rows = docs.filter((row) => matches(row, filter))
            rows.forEach((row) => apply(row, update, false))
            return { matchedCount: rows.length, modifiedCount: rows.length }
        },
        findOneAndDelete: (filter: Filter) => {
            const index = docs.findIndex((row) => matches(row, filter))
            const [removed] = index >= 0 ? docs.splice(index, 1) : [null]
            return lean(removed ?? null)
        },
        deleteOne: async (filter: Filter) => {
            const index = docs.findIndex((row) => matches(row, filter))
            if (index >= 0) docs.splice(index, 1)
            return { deletedCount: index >= 0 ? 1 : 0 }
        },
        create: async (doc: Record<string, unknown>) => {
            // `_id` é sempre único (como no banco); os demais índices vêm de `unique`.
            if (doc._id !== undefined && docs.some((row) => String(row._id) === String(doc._id))) throw duplicateKey()
            assertUnique({ _id: new Types.ObjectId(), ...doc } as Doc, docs)
            return model.seed(doc)
        },
        insertMany: async (rows: Record<string, unknown>[]) => {
            const created = rows.map((row) => ({ _id: new Types.ObjectId(), createdAt: new Date(), updatedAt: new Date(), ...deepClone(row) }) as Doc)
            created.forEach((row, index) => assertUnique(row, [...docs, ...created.slice(0, index)]))
            return created.map((row) => model.seed(row))
        },
        deleteMany: async (filter: Filter) => {
            const before = docs.length
            const keep = docs.filter((row) => !matches(row, filter))
            docs.splice(0, docs.length, ...keep)
            return { deletedCount: before - keep.length }
        },
        /** Estado para simular transação: `restore(snapshot())` desfaz o que foi gravado depois. */
        snapshot: () => docs.map((row) => deepClone(row)),
        restore: (rows: Doc[]) => void docs.splice(0, docs.length, ...rows),
    }
    return model
}
