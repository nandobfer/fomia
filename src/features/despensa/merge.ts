import type { PantryUnit } from "./constants"
import { normalizeBarcode, normalizeName, uniqueCategories } from "./normalize"
import type { Nutrition, NutritionExtra } from "./schemas"
import { convertQuantity, roundQuantity } from "./units"

/**
 * Regras de soma da despensa (módulo PURO, ponto ÚNICO): a conferência usa para o aviso "Será somado a…" e o servidor
 * para gravar. Os itens novos são processados em ordem; repetidos no mesmo envio somam entre si.
 *
 * 1. Mesmo produto: mesmo nome (sem caixa nem acento), de qualquer marca, OU mesmo código de barras.
 * 2. Códigos de barras diferentes nos dois itens: não soma.
 * 3. Só um com código: soma e o resultado fica com o código.
 * 4. g↔kg e ml↔L convertem para a unidade do item de destino; unidades que não convertem criam outro item.
 * 5. Os dados do destino ficam; só os vazios são preenchidos; categorias e fotos novas são acrescentadas.
 */

export interface MergeableItem<F> {
    nome: string
    quantidade: number
    unidade: PantryUnit
    categorias: string[]
    marca: string | null
    codigoBarras: string | null
    nutricional: Nutrition
    nutricionalExtra: NutritionExtra[]
    fotos: F[]
}

export type MergeTarget = { tipo: "existente"; id: string; nome: string; quantidade: number; unidade: PantryUnit } | { tipo: "conferencia"; indice: number; nome: string; quantidade: number; unidade: PantryUnit }

export interface MergePlan<F> {
    /** Uma decisão por item novo, na ordem: `null` = vira item próprio. `quantidade` é a do destino ANTES desta soma. */
    destinos: (MergeTarget | null)[]
    /** Estado final dos itens existentes que receberam soma. */
    atualizacoes: { id: string; dados: MergeableItem<F> }[]
    /** Itens novos a criar (já com o que somou neles), com os índices dos itens da conferência que os formam. */
    criacoes: { dados: MergeableItem<F>; origens: number[] }[]
}

interface PoolEntry<F> {
    ref: { tipo: "existente"; id: string } | { tipo: "conferencia"; indice: number }
    dados: MergeableItem<F>
    alterado: boolean
    origens: number[]
}

const sameProduct = <F>(entry: PoolEntry<F>, item: MergeableItem<F>): "codigo" | "nome" | null => {
    const a = normalizeBarcode(entry.dados.codigoBarras)
    const b = normalizeBarcode(item.codigoBarras)
    if (a && b) return a === b ? "codigo" : null
    return normalizeName(entry.dados.nome) === normalizeName(item.nome) ? "nome" : null
}

/** Destino da soma: código de barras igual tem prioridade sobre o nome; unidades que não convertem ficam de fora. */
function findTarget<F>(pool: readonly PoolEntry<F>[], item: MergeableItem<F>): PoolEntry<F> | null {
    let byName: PoolEntry<F> | null = null
    for (const entry of pool) {
        const match = sameProduct(entry, item)
        if (!match || convertQuantity(item.quantidade, item.unidade, entry.dados.unidade) === null) continue
        if (match === "codigo") return entry
        byName ??= entry
    }
    return byName
}

const isEmpty = (value: unknown) => value === null || value === undefined || value === ""

/** Junta `source` em `target`: soma a quantidade convertida e só preenche o que está vazio. */
export function mergeInto<F>(target: MergeableItem<F>, source: MergeableItem<F>): MergeableItem<F> {
    const converted = convertQuantity(source.quantidade, source.unidade, target.unidade)
    if (converted === null) throw new Error("Unidades que não se convertem não somam")
    const nutricional = { ...target.nutricional }
    for (const key of Object.keys(nutricional) as (keyof Nutrition)[]) {
        if (isEmpty(nutricional[key]) && !isEmpty(source.nutricional[key])) (nutricional as Record<string, unknown>)[key] = source.nutricional[key]
    }
    const extraNames = new Set(target.nutricionalExtra.map((row) => normalizeName(row.nome)))
    return {
        ...target,
        quantidade: roundQuantity(target.quantidade + converted),
        marca: target.marca ?? source.marca,
        codigoBarras: normalizeBarcode(target.codigoBarras) ? target.codigoBarras : source.codigoBarras,
        categorias: uniqueCategories([...target.categorias, ...source.categorias]),
        nutricional,
        nutricionalExtra: [...target.nutricionalExtra, ...source.nutricionalExtra.filter((row) => !extraNames.has(normalizeName(row.nome)))],
        fotos: [...target.fotos, ...source.fotos],
    }
}

export function planMerge<F>(existentes: readonly (MergeableItem<F> & { id: string })[], novos: readonly MergeableItem<F>[]): MergePlan<F> {
    const pool: PoolEntry<F>[] = existentes.map(({ id, ...dados }) => ({ ref: { tipo: "existente", id }, dados: dados as MergeableItem<F>, alterado: false, origens: [] }))
    const destinos: (MergeTarget | null)[] = []
    novos.forEach((item, indice) => {
        const entry = findTarget(pool, item)
        if (!entry) {
            destinos.push(null)
            pool.push({ ref: { tipo: "conferencia", indice }, dados: { ...item, categorias: uniqueCategories(item.categorias) }, alterado: true, origens: [indice] })
            return
        }
        const before = { nome: entry.dados.nome, quantidade: entry.dados.quantidade, unidade: entry.dados.unidade }
        destinos.push(entry.ref.tipo === "existente" ? { tipo: "existente", id: entry.ref.id, ...before } : { tipo: "conferencia", indice: entry.ref.indice, ...before })
        entry.dados = mergeInto(entry.dados, item)
        entry.alterado = true
        entry.origens.push(indice)
    })
    const atualizacoes: MergePlan<F>["atualizacoes"] = []
    const criacoes: MergePlan<F>["criacoes"] = []
    for (const entry of pool) {
        if (!entry.alterado) continue
        if (entry.ref.tipo === "existente") atualizacoes.push({ id: entry.ref.id, dados: entry.dados })
        else criacoes.push({ dados: entry.dados, origens: entry.origens })
    }
    return { destinos, atualizacoes, criacoes }
}
