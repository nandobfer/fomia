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
 * Tira o ruído de ponto flutuante (5.499999…) por dígitos significativos, não por casas decimais fixas: um valor
 * positivo, por menor que seja (0,0004 g em kg = 0,0000004 kg), nunca vira zero. A tela mostra 3 casas
 * (`formatQuantity`).
 */
export const roundQuantity = (value: number) => (value === 0 ? 0 : Number(value.toPrecision(12)))

/** Converte `quantidade` de `from` para `to`; `null` quando as unidades não se convertem. */
export function convertQuantity(quantidade: number, from: PantryUnit, to: PantryUnit): number | null {
    if (!unitsCompatible(from, to)) return null
    return roundQuantity((quantidade * UNIT_FACTORS[from].fator) / UNIT_FACTORS[to].fator)
}

const quantityFormat = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 3 })

const SMALLEST_SHOWN = 0.001

/** Quantidade em pt-BR com até 3 casas; positiva abaixo disso aparece como "< 0,001", nunca como zero. */
export const formatQuantity = (value: number) => (value > 0 && value < SMALLEST_SHOWN ? `< ${quantityFormat.format(SMALLEST_SHOWN)}` : quantityFormat.format(value))
export const unitLabel = (unit: PantryUnit) => PANTRY_UNIT_LABELS[unit]
/** "5,5 kg", "2 unidade". */
export const formatAmount = (quantidade: number, unidade: PantryUnit) => `${formatQuantity(quantidade)} ${unitLabel(unidade)}`
