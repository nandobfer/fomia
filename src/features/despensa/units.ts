import { PANTRY_CONTENT_UNIT_LABELS, PANTRY_PACKAGE_LABELS, type PantryContentUnit, type PantryPackageType } from "./constants"

/**
 * Embalagens e conteúdo (módulo PURO). A `quantidade` do item é o número de embalagens; o conteúdo (`conteudoValor` +
 * `conteudoUnidade`) é o que cabe em UMA delas. Famílias do conteúdo: mg↔g↔kg (massa), ml↔L (volume) e "unidade"
 * (contagem) só com "unidade".
 */
const CONTENT_FACTORS: Record<PantryContentUnit, { familia: "massa" | "volume" | "contagem"; fator: number }> = {
    mg: { familia: "massa", fator: 1 },
    g: { familia: "massa", fator: 1000 },
    kg: { familia: "massa", fator: 1_000_000 },
    ml: { familia: "volume", fator: 1 },
    l: { familia: "volume", fator: 1000 },
    unidade: { familia: "contagem", fator: 1 },
}

/** Conteúdo de UMA embalagem: valor e unidade juntos, ou os dois `null`. */
export interface PackagingContent {
    conteudoValor: number | null
    conteudoUnidade: PantryContentUnit | null
}

/** Embalagem completa do item (sem a quantidade). */
export interface Packaging extends PackagingContent {
    embalagem: PantryPackageType
}

export const contentUnitsCompatible = (a: PantryContentUnit, b: PantryContentUnit) => CONTENT_FACTORS[a].familia === CONTENT_FACTORS[b].familia

/**
 * Tira só o ruído de ponto flutuante (0.30000000000000004, 5.499999999999999) com 15 dígitos significativos, o limite
 * exato de um double: um valor positivo, por menor que seja (0,0004 g em kg = 0,0000004 kg), nunca vira zero, e um saldo
 * grande (1.234.567,890124 kg) não perde casas. A tela mostra 3 casas (`formatQuantity`).
 */
export function roundQuantity(value: number): number {
    if (value === 0 || !Number.isFinite(value)) return value
    const rounded = Number(value.toPrecision(15))
    // Perto do maior double, a string arredondada passa do limite e vira Infinity: fica o valor original.
    return Number.isFinite(rounded) ? rounded : value
}

/** Quantidade que pode ser gravada (número finito e não negativo). */
export const isStorableQuantity = (value: number) => Number.isFinite(value) && value >= 0

/** Soma de saldo + reposição positiva: nunca grava menos do que havia nem descarta um incremento representável. */
export function addQuantity(saldo: number, incremento: number): number {
    const exact = saldo + incremento
    const rounded = roundQuantity(exact)
    return incremento > 0 && rounded <= saldo ? exact : rounded
}

/** Converte um conteúdo de `from` para `to`; `null` quando as unidades não se convertem. */
export function convertContent(valor: number, from: PantryContentUnit, to: PantryContentUnit): number | null {
    if (!contentUnitsCompatible(from, to)) return null
    // Razão entre os fatores primeiro (kg→kg = 1, g→kg = 0,001): o passo intermediário nunca estoura um valor que cabe.
    return roundQuantity(valor * (CONTENT_FACTORS[from].fator / CONTENT_FACTORS[to].fator))
}

/** Conteúdo informado (valor e unidade), ou `null` quando falta qualquer um dos dois. */
export function contentOf(item: PackagingContent): { valor: number; unidade: PantryContentUnit } | null {
    return item.conteudoValor !== null && item.conteudoUnidade !== null ? { valor: item.conteudoValor, unidade: item.conteudoUnidade } : null
}

/** Mesmo conteúdo por embalagem: os dois vazios, ou da mesma família e iguais depois da conversão (1000 g = 1 kg). */
export function sameContent(a: PackagingContent, b: PackagingContent): boolean {
    const left = contentOf(a)
    const right = contentOf(b)
    if (!left || !right) return !left && !right
    const converted = convertContent(left.valor, left.unidade, right.unidade)
    return converted !== null && converted === roundQuantity(right.valor)
}

/** Mesma embalagem (só campos estáveis: tipo e conteúdo; a quantidade nunca entra). */
export const samePackaging = (a: Packaging, b: Packaging) => a.embalagem === b.embalagem && sameContent(a, b)

const quantityFormat = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 3 })

const SMALLEST_SHOWN = 0.001

/** Quantidade em pt-BR com até 3 casas; positiva abaixo disso aparece como "< 0,001", nunca como zero. */
export const formatQuantity = (value: number) => (value > 0 && value < SMALLEST_SHOWN ? `< ${quantityFormat.format(SMALLEST_SHOWN)}` : quantityFormat.format(value))

/** Singular quando 0 < q < 2 ("1,5 pacote"); plural no resto ("0 pacotes", "2 pacotes"). */
const isSingular = (quantidade: number) => quantidade > 0 && quantidade < 2

/** Rótulo do tipo de embalagem para a quantidade ("caixa", "caixas"). */
export const packageLabel = (embalagem: PantryPackageType, quantidade: number) => PANTRY_PACKAGE_LABELS[embalagem][isSingular(quantidade) ? "singular" : "plural"]

export const contentUnitLabel = (unidade: PantryContentUnit) => PANTRY_CONTENT_UNIT_LABELS[unidade]

/** "1 kg", "20 mg", "12 unidades". */
export function formatContent(valor: number, unidade: PantryContentUnit): string {
    const label = unidade === "unidade" ? (isSingular(valor) ? "unidade" : "unidades") : contentUnitLabel(unidade)
    return `${formatQuantity(valor)} ${label}`
}

/** Complemento do conteúdo: " de 1 kg", " com 12 unidades" ou vazio. */
function contentSuffix(item: PackagingContent): string {
    const content = contentOf(item)
    if (!content) return ""
    return `${content.unidade === "unidade" ? " com" : " de"} ${formatContent(content.valor, content.unidade)}`
}

/** Embalagem sem a quantidade: "pacote de 5 kg", "caixa com 12 unidades", "unidade". */
export const formatPackagingUnit = (item: Packaging) => `${packageLabel(item.embalagem, 1)}${contentSuffix(item)}`

/** Item inteiro: "2 caixas de 1 kg", "1 caixa de 20 mg", "1 caixa com 12 unidades", "3 unidades". */
export const formatPackaging = (item: Packaging & { quantidade: number }) => `${formatQuantity(item.quantidade)} ${packageLabel(item.embalagem, item.quantidade)}${contentSuffix(item)}`

/** Passo dos botões − / + no painel do item: 1 embalagem. */
export const QUANTITY_STEP = 1

/**
 * Quantidade depois de um toque em − (`-1`) ou + (`1`): nunca abaixo de 0; resultado não finito mantém o valor. Como
 * em `addQuantity`, o arredondamento nunca inverte o sentido do toque: se ele levaria o + a um valor menor ou igual ao
 * atual (ou o − a um maior ou igual), fica o resultado exato.
 */
export function stepQuantity(value: number, direction: 1 | -1): number {
    const exact = value + direction * QUANTITY_STEP
    if (!Number.isFinite(exact)) return value
    const rounded = roundQuantity(exact)
    const keepsDirection = direction > 0 ? rounded > value : rounded < value
    const next = keepsDirection ? rounded : exact
    return Math.max(0, next)
}
