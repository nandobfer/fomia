import { acceptableDetectedCode, validGtin } from "./barcode/gtin"
import { PANTRY_ITEM_PHOTOS_MAX } from "./constants"
import { addNotaNames, mergeInto, type MergeableItem } from "./merge"
import { normalizeBarcode, uniqueCategories } from "./normalize"
import { appendPhotos, type CoverPhoto } from "./photos"
import { EMPTY_NUTRITION, type Nutrition, type ReviewItem } from "./schemas"

/**
 * "Adicionar produto" (módulo PURO): o código de barras lido no aparelho e o rótulo lido pela IA viram UM produto, e a
 * leitura é aplicada a um produto já cadastrado. Nenhuma das duas leituras bloqueia a outra.
 *
 * Código: o lido na foto (aceito pelo decodificador) vale primeiro; sem ele, o que a IA leu, só com o dígito
 * verificador certo; sem nenhum, o produto fica sem código. Códigos diferentes nas fotos nunca gravam direto.
 */

export interface ProductReading {
    /** O produto lido (`null` = nada reconhecido: nem código nem rótulo). Nome vazio = só o código foi lido. */
    item: ReviewItem | null
    codigo: string | null
    /** As fotos mostram códigos diferentes: o produto não é certo, vai para a conferência. */
    codigosDivergentes: boolean
    /** A IA leu o rótulo (há nome): os dados do rótulo atualizam o produto cadastrado. */
    rotulo: boolean
}

export interface CombineInput {
    /** Códigos lidos no aparelho, por foto, na ordem das fotos. */
    codigosDasFotos: readonly (readonly string[])[]
    /** Itens que a IA leu (a instrução pede um só; mais de um são juntados no primeiro). */
    itens: readonly ReviewItem[]
    /** Ids de todas as fotos do produto, na ordem do envio: todas ficam com o produto. */
    fotos: readonly string[]
    newKey: () => string
}

/** Proposta mínima quando só o código foi lido: a conferência pede o nome. */
function codeOnlyItem(chave: string, codigo: string, fotos: readonly string[]): ReviewItem {
    return { chave, nome: "", quantidade: 1, embalagem: "unidade", conteudoValor: null, conteudoUnidade: null, categorias: [], marca: null, codigoBarras: codigo, nutricional: { ...EMPTY_NUTRITION }, nutricionalExtra: [], fotos: [...fotos], foraDaNota: false, validade: null }
}

/** Junta os itens lidos no primeiro (só preenche o que está vazio; a quantidade é a do primeiro). */
function joinItems(itens: readonly ReviewItem[]): ReviewItem {
    const [first, ...rest] = itens as [ReviewItem, ...ReviewItem[]]
    let joined: ReviewItem = { ...first }
    for (const other of rest) {
        const nutricional: Nutrition = { ...joined.nutricional }
        for (const key of Object.keys(nutricional) as (keyof Nutrition)[]) if (nutricional[key] === null && other.nutricional[key] !== null) (nutricional as Record<string, unknown>)[key] = other.nutricional[key]
        const content = joined.conteudoValor === null && other.conteudoValor !== null
        joined = {
            ...joined,
            nome: joined.nome || other.nome,
            marca: joined.marca ?? other.marca,
            codigoBarras: joined.codigoBarras ?? other.codigoBarras,
            conteudoValor: content ? other.conteudoValor : joined.conteudoValor,
            conteudoUnidade: content ? other.conteudoUnidade : joined.conteudoUnidade,
            categorias: uniqueCategories([...joined.categorias, ...other.categorias]),
            nutricional,
            nutricionalExtra: joined.nutricionalExtra.length ? joined.nutricionalExtra : other.nutricionalExtra,
            validade: joined.validade ?? other.validade,
            fotos: [...joined.fotos, ...other.fotos],
        }
    }
    return joined
}

/** Código + rótulo → um produto. Ver a regra do código no topo do módulo. */
export function combineProductReading(input: CombineInput): ProductReading {
    const detected: string[] = []
    for (const codes of input.codigosDasFotos) {
        for (const raw of codes) {
            const code = acceptableDetectedCode(raw)
            if (code && !detected.includes(code)) detected.push(code)
        }
    }
    const lido = input.itens.length ? joinItems(input.itens) : null
    const aiCode = lido && validGtin(normalizeBarcode(lido.codigoBarras)) ? normalizeBarcode(lido.codigoBarras) : null
    const codigosDivergentes = detected.length > 1
    const codigo = codigosDivergentes && aiCode && detected.includes(aiCode) ? aiCode : (detected[0] ?? aiCode)
    if (!lido && !codigo) return { item: null, codigo: null, codigosDivergentes, rotulo: false }
    // Todas as fotos ficam com o produto; as que a IA apontou vêm primeiro (a frente, que vira a capa).
    const ordem = [...new Set([...(lido?.fotos ?? []).filter((id) => input.fotos.includes(id)), ...input.fotos])]
    if (!lido) return { item: codeOnlyItem(input.newKey(), codigo!, ordem), codigo, codigosDivergentes, rotulo: false }
    return { item: { ...lido, codigoBarras: codigo, fotos: ordem, foraDaNota: false }, codigo, codigosDivergentes, rotulo: lido.nome.trim().length > 0 }
}

export type ProductSaveDecision = { tipo: "direto"; itemId: string } | { tipo: "conferencia" }

/** Grava direto só quando o código lido (único) já é de um produto da despensa; senão, conferência (produto novo). */
export function decideProductSave(reading: ProductReading, despensa: readonly { id: string; codigoBarras: string | null }[]): ProductSaveDecision {
    if (!reading.item || !reading.codigo || reading.codigosDivergentes) return { tipo: "conferencia" }
    const found = despensa.find((item) => normalizeBarcode(item.codigoBarras) === reading.codigo)
    return found ? { tipo: "direto", itemId: found.id } : { tipo: "conferencia" }
}

/** Dados do rótulo que sobrescrevem o cadastro (só os lidos). */
export type LabelData = Pick<ReviewItem, "nome" | "marca" | "conteudoValor" | "conteudoUnidade" | "categorias" | "nutricional" | "nutricionalExtra" | "validade">

export interface ApplyOptions<F> {
    /** O que soma: o número de embalagens (e a embalagem/conteúdo da leitura, para o granel). Fotos e nomes vêm à parte. */
    entrada: MergeableItem<F>
    /** Leitura do rótulo (sobrescreve o que trouxe) ou `null` (ex.: item da nota vinculado: só soma). */
    rotulo: LabelData | null
    fotos: readonly F[]
    nomeNota?: string | null
    maxFotos?: number
}

/** Campos do rótulo que a leitura mudou (vai para a auditoria). */
export type LabelField = "nome" | "marca" | "conteudo" | "categorias" | "nutricional" | "nutricionalExtra" | "validade"

/**
 * Aplica a leitura num produto cadastrado: soma as embalagens pela regra de sempre (`mergeInto`: granel soma o conteúdo)
 * e, com rótulo, SOBRESCREVE o que ele trouxe — nome, marca, conteúdo (só com valor e unidade, e fora do granel), cada
 * campo nutricional lido, as linhas extras (quando vierem) e a validade; categorias são juntadas. Tipo da embalagem e
 * código ficam. As fotos são acrescentadas sem trocar a capa (até o teto) e o nome da nota entra na lista.
 */
export function applyProductReading<F extends CoverPhoto>(existente: MergeableItem<F>, options: ApplyOptions<F>): { dados: MergeableItem<F>; descartadas: number; alterados: LabelField[] } {
    const merged = mergeInto({ ...existente, fotos: [] as F[] }, { ...options.entrada, fotos: [], nomesNota: [] })
    const dados: MergeableItem<F> = { ...merged, nomesNota: addNotaNames(existente.nomesNota, [options.nomeNota]) }
    const alterados: LabelField[] = []
    const rotulo = options.rotulo
    if (rotulo) {
        const nome = rotulo.nome.trim()
        if (nome && nome !== dados.nome) {
            dados.nome = nome
            alterados.push("nome")
        }
        if (rotulo.marca && rotulo.marca !== dados.marca) {
            dados.marca = rotulo.marca
            alterados.push("marca")
        }
        if (rotulo.conteudoValor !== null && rotulo.conteudoUnidade !== null && dados.embalagem !== "granel" && (rotulo.conteudoValor !== dados.conteudoValor || rotulo.conteudoUnidade !== dados.conteudoUnidade)) {
            dados.conteudoValor = rotulo.conteudoValor
            dados.conteudoUnidade = rotulo.conteudoUnidade
            alterados.push("conteudo")
        }
        const categorias = uniqueCategories([...dados.categorias, ...rotulo.categorias])
        if (categorias.length !== dados.categorias.length) {
            dados.categorias = categorias
            alterados.push("categorias")
        }
        const nutricional = { ...dados.nutricional }
        let nutritionChanged = false
        for (const key of Object.keys(rotulo.nutricional) as (keyof Nutrition)[]) {
            const value = rotulo.nutricional[key]
            if (value === null || value === nutricional[key]) continue
            ;(nutricional as Record<string, unknown>)[key] = value
            nutritionChanged = true
        }
        if (nutritionChanged) {
            dados.nutricional = nutricional
            alterados.push("nutricional")
        }
        if (rotulo.nutricionalExtra.length) {
            dados.nutricionalExtra = rotulo.nutricionalExtra.map((row) => ({ ...row }))
            alterados.push("nutricionalExtra")
        }
        if (rotulo.validade && rotulo.validade !== dados.validade) {
            dados.validade = rotulo.validade
            alterados.push("validade")
        }
    }
    const { fotos, descartadas } = appendPhotos(existente.fotos, options.fotos, options.maxFotos ?? PANTRY_ITEM_PHOTOS_MAX)
    return { dados: { ...dados, fotos }, descartadas, alterados }
}
