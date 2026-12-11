import { normalizeBarcode, normalizeName, uniqueCategories } from "./normalize"
import type { Nutrition, NutritionExtra } from "./schemas"
import { addQuantity, contentOf, contentUnitsCompatible, convertContent, roundQuantity, samePackaging, type Packaging } from "./units"

/**
 * Regras de soma da despensa (módulo PURO, ponto ÚNICO): a conferência usa para o aviso "Será somado a…" e o servidor
 * para gravar. A `quantidade` é o número de embalagens; o conteúdo é o de UMA embalagem. Os itens novos são processados
 * em ordem; repetidos no mesmo envio somam entre si.
 *
 * 1. Mesmo código de barras nos dois: mesmo produto, de qualquer nome. Soma as embalagens e vale a embalagem do destino
 *    (só um conteúdo vazio é preenchido); tipo ou conteúdo diferentes marcam `divergente`.
 * 2. Códigos diferentes nos dois: não soma.
 * 3. Sem código em algum dos lados: soma só com o mesmo nome (sem caixa nem acento) E a mesma embalagem (`samePackaging`:
 *    tipo igual e conteúdo igual depois da conversão, 1000 g = 1 kg). O resultado fica com o código de quem tiver.
 * 4. Granel: soma o conteúdo total (convertido para a unidade do destino) numa porção só.
 * 5. Os dados do destino ficam; só os vazios são preenchidos; categorias e fotos novas são acrescentadas.
 */

export interface MergeableItem<F> extends Packaging {
    nome: string
    /** Número de embalagens. */
    quantidade: number
    categorias: string[]
    marca: string | null
    codigoBarras: string | null
    nutricional: Nutrition
    nutricionalExtra: NutritionExtra[]
    fotos: F[]
    /** Validade lida no rótulo (`AAAA-MM-DD`). */
    validade?: string | null
    /** Nomes com que o produto apareceu nas notas (o mais recente por último). */
    nomesNota?: string[]
}

/** Acrescenta os nomes da nota que ainda não estão (comparados sem acento nem caixa); o mais recente fica por último. */
export function addNotaNames(current: readonly string[] | undefined, novos: readonly (string | null | undefined)[]): string[] {
    const out = [...(current ?? [])]
    for (const raw of novos) {
        const nome = raw?.trim()
        if (!nome) continue
        const key = normalizeName(nome)
        const index = out.findIndex((row) => normalizeName(row) === key)
        if (index >= 0) out.splice(index, 1)
        out.push(nome)
    }
    return out
}

/** Estado do destino ANTES desta soma (para o aviso da conferência). */
type TargetState = Packaging & { nome: string; quantidade: number; divergente: boolean }

export type MergeTarget = ({ tipo: "existente"; id: string } | { tipo: "conferencia"; indice: number }) & TargetState

export interface MergePlan<F> {
    /** Uma decisão por item novo, na ordem: `null` = vira item próprio. */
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

/** Os dois a granel com conteúdo da mesma família: somam o conteúdo. */
function bulkContents(target: Packaging, source: Packaging): boolean {
    if (target.embalagem !== "granel" || source.embalagem !== "granel") return false
    const a = contentOf(target)
    const b = contentOf(source)
    return Boolean(a && b && contentUnitsCompatible(a.unidade, b.unidade))
}

/** Embalagem que soma sem código de barras: a mesma (`samePackaging`) ou granel com conteúdo da mesma família. */
const packagingMatches = (a: Packaging, b: Packaging) => samePackaging(a, b) || bulkContents(a, b)

const sameProduct = <F>(entry: PoolEntry<F>, item: MergeableItem<F>): "codigo" | "nome" | null => {
    const a = normalizeBarcode(entry.dados.codigoBarras)
    const b = normalizeBarcode(item.codigoBarras)
    if (a && b) return a === b ? "codigo" : null
    return normalizeName(entry.dados.nome) === normalizeName(item.nome) && packagingMatches(entry.dados, item) ? "nome" : null
}

/** Destino da soma: código de barras igual tem prioridade sobre o nome. */
function findTarget<F>(pool: readonly PoolEntry<F>[], item: MergeableItem<F>): { entry: PoolEntry<F>; match: "codigo" | "nome" } | null {
    let byName: PoolEntry<F> | null = null
    for (const entry of pool) {
        const match = sameProduct(entry, item)
        if (match === "codigo") return { entry, match }
        if (match) byName ??= entry
    }
    return byName ? { entry: byName, match: "nome" } : null
}

const isEmpty = (value: unknown) => value === null || value === undefined || value === ""

/** Embalagens e conteúdo do resultado: granel soma o conteúdo total; os demais somam as embalagens. */
function mergePackaging<F>(target: MergeableItem<F>, source: MergeableItem<F>): Pick<MergeableItem<F>, "quantidade" | "embalagem" | "conteudoValor" | "conteudoUnidade"> {
    const targetContent = contentOf(target)
    const sourceContent = contentOf(source)
    if (bulkContents(target, source) && targetContent && sourceContent) {
        const converted = convertContent(sourceContent.valor, sourceContent.unidade, targetContent.unidade) ?? 0
        const total = addQuantity(roundQuantity(target.quantidade * targetContent.valor), roundQuantity(source.quantidade * converted))
        return { quantidade: 1, embalagem: "granel", conteudoValor: total, conteudoUnidade: targetContent.unidade }
    }
    return {
        quantidade: addQuantity(target.quantidade, source.quantidade),
        embalagem: target.embalagem,
        // A embalagem do destino prevalece; só um conteúdo vazio é preenchido.
        conteudoValor: targetContent ? targetContent.valor : (sourceContent?.valor ?? null),
        conteudoUnidade: targetContent ? targetContent.unidade : (sourceContent?.unidade ?? null),
    }
}

/** Junta `source` em `target`: soma as embalagens e só preenche o que está vazio. */
export function mergeInto<F>(target: MergeableItem<F>, source: MergeableItem<F>): MergeableItem<F> {
    const nutricional = { ...target.nutricional }
    for (const key of Object.keys(nutricional) as (keyof Nutrition)[]) {
        if (isEmpty(nutricional[key]) && !isEmpty(source.nutricional[key])) (nutricional as Record<string, unknown>)[key] = source.nutricional[key]
    }
    const extraNames = new Set(target.nutricionalExtra.map((row) => normalizeName(row.nome)))
    return {
        ...target,
        ...mergePackaging(target, source),
        marca: target.marca ?? source.marca,
        codigoBarras: normalizeBarcode(target.codigoBarras) ? target.codigoBarras : source.codigoBarras,
        categorias: uniqueCategories([...target.categorias, ...source.categorias]),
        nutricional,
        nutricionalExtra: [...target.nutricionalExtra, ...source.nutricionalExtra.filter((row) => !extraNames.has(normalizeName(row.nome)))],
        fotos: [...target.fotos, ...source.fotos],
        validade: target.validade ?? source.validade ?? null,
        nomesNota: addNotaNames(target.nomesNota, source.nomesNota ?? []),
    }
}

export function planMerge<F>(existentes: readonly (MergeableItem<F> & { id: string })[], novos: readonly MergeableItem<F>[]): MergePlan<F> {
    const pool: PoolEntry<F>[] = existentes.map(({ id, ...dados }) => ({ ref: { tipo: "existente", id }, dados: dados as MergeableItem<F>, alterado: false, origens: [] }))
    const destinos: (MergeTarget | null)[] = []
    novos.forEach((item, indice) => {
        const found = findTarget(pool, item)
        if (!found) {
            destinos.push(null)
            pool.push({ ref: { tipo: "conferencia", indice }, dados: { ...item, categorias: uniqueCategories(item.categorias) }, alterado: true, origens: [indice] })
            return
        }
        const { entry, match } = found
        const before: TargetState = {
            nome: entry.dados.nome,
            quantidade: entry.dados.quantidade,
            embalagem: entry.dados.embalagem,
            conteudoValor: entry.dados.conteudoValor,
            conteudoUnidade: entry.dados.conteudoUnidade,
            divergente: match === "codigo" && !packagingMatches(entry.dados, item),
        }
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
