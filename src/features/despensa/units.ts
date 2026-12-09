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

/** Arredonda em 3 casas (evita 5.499999 nas somas). */
export const roundQuantity = (value: number) => Math.round(value * 1000) / 1000

/** Converte `quantidade` de `from` para `to`; `null` quando as unidades não se convertem. */
export function convertQuantity(quantidade: number, from: PantryUnit, to: PantryUnit): number | null {
    if (!unitsCompatible(from, to)) return null
    return roundQuantity((quantidade * UNIT_FACTORS[from].fator) / UNIT_FACTORS[to].fator)
}

const quantityFormat = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 3 })

export const formatQuantity = (value: number) => quantityFormat.format(value)
export const unitLabel = (unit: PantryUnit) => PANTRY_UNIT_LABELS[unit]
/** "5,5 kg", "2 unidade". */
export const formatAmount = (quantidade: number, unidade: PantryUnit) => `${formatQuantity(quantidade)} ${unitLabel(unidade)}`
