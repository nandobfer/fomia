import { PANTRY_UNIT_LABELS, type PantryUnit } from "./constants"

/**
 * Famílias de unidade (módulo PURO): g↔kg e ml↔L se convertem; "unidade" só soma com "unidade".
 */
const UNIT_FACTORS: Record<PantryUnit, { familia: "massa" | "volume" | "contagem"; fator: number }> = {
    g: { familia: "massa", fator: 1 },
    kg: { familia: "massa", fator: 1000 },
    ml: { familia: "volume", fator: 1 },
    l: { familia: "volume", fator: 1000 },
    unidade: { familia: "contagem", fator: 1 },
}

export const unitsCompatible = (a: PantryUnit, b: PantryUnit) => UNIT_FACTORS[a].familia === UNIT_FACTORS[b].familia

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

/** Converte `quantidade` de `from` para `to`; `null` quando as unidades não se convertem. */
export function convertQuantity(quantidade: number, from: PantryUnit, to: PantryUnit): number | null {
    if (!unitsCompatible(from, to)) return null
    // Razão entre os fatores primeiro (kg→kg = 1, g→kg = 0,001): o passo intermediário nunca estoura um valor que cabe.
    return roundQuantity(quantidade * (UNIT_FACTORS[from].fator / UNIT_FACTORS[to].fator))
}

const quantityFormat = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 3 })

const SMALLEST_SHOWN = 0.001

/** Quantidade em pt-BR com até 3 casas; positiva abaixo disso aparece como "< 0,001", nunca como zero. */
export const formatQuantity = (value: number) => (value > 0 && value < SMALLEST_SHOWN ? `< ${quantityFormat.format(SMALLEST_SHOWN)}` : quantityFormat.format(value))
export const unitLabel = (unit: PantryUnit) => PANTRY_UNIT_LABELS[unit]
/** "5,5 kg", "2 unidade". */
export const formatAmount = (quantidade: number, unidade: PantryUnit) => `${formatQuantity(quantidade)} ${unitLabel(unidade)}`

/** Passo dos botões − / + no painel do item: 1 unidade, 100 g ou ml, 0,5 kg ou L. */
export const QUANTITY_STEPS: Record<PantryUnit, number> = { unidade: 1, g: 100, ml: 100, kg: 0.5, l: 0.5 }

/**
 * Quantidade depois de um toque em − (`-1`) ou + (`1`): nunca abaixo de 0; resultado não finito mantém o valor. Como
 * em `addQuantity`, o arredondamento nunca inverte o sentido do toque: se ele levaria o + a um valor menor ou igual ao
 * atual (ou o − a um maior ou igual), fica o resultado exato.
 */
export function stepQuantity(value: number, unit: PantryUnit, direction: 1 | -1): number {
    const exact = value + direction * QUANTITY_STEPS[unit]
    if (!Number.isFinite(exact)) return value
    const rounded = roundQuantity(exact)
    const keepsDirection = direction > 0 ? rounded > value : rounded < value
    const next = keepsDirection ? rounded : exact
    return Math.max(0, next)
}
