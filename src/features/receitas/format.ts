import { formatQuantity, packageLabel } from "@/features/despensa/units"
import type { PantryPackageType } from "@/features/despensa/constants"
import { PANTRY_USAGE_LABELS, type PantryUsageLevel } from "./constants"
import type { RecipeIngredient } from "./types"

/** Exibição das Receitas (módulo PURO). */

const amountFormat = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 2 })

/** "2 colheres de sopa", "300 g", "a gosto". */
export function formatIngredientAmount(ingredient: Pick<RecipeIngredient, "quantidade" | "medida">): string {
    if (ingredient.quantidade === null) return ingredient.medida || "a gosto"
    return `${amountFormat.format(ingredient.quantidade)} ${ingredient.medida}`.trim()
}

/** "0,03 pacote" (o consumo em fração da embalagem). */
export const formatPackageFraction = (valor: number, embalagem: PantryPackageType | null) => (embalagem ? `${formatQuantity(valor)} ${packageLabel(embalagem, valor)}` : formatQuantity(valor))

/** "35 min", "1 h 10 min". */
export function formatPrepTime(minutes: number): string {
    if (minutes < 60) return `${minutes} min`
    const hours = Math.floor(minutes / 60)
    const rest = minutes % 60
    return rest ? `${hours} h ${rest} min` : `${hours} h`
}

export const formatServings = (porcoes: number) => (porcoes === 1 ? "1 porção" : `${porcoes} porções`)

export const pantryUsageLabel = (level: number) => PANTRY_USAGE_LABELS[(Math.min(5, Math.max(1, Math.round(level))) as PantryUsageLevel)]

/** "Cozinhada 3 vezes · última em 12/12". */
export function cookedLabel(vezes: number, ultima: string | null): string | null {
    if (!vezes) return null
    const times = vezes === 1 ? "Cozinhada 1 vez" : `Cozinhada ${vezes} vezes`
    if (!ultima) return times
    const date = new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "2-digit", timeZone: "America/Sao_Paulo" }).format(new Date(ultima))
    return `${times} · última em ${date}`
}

export const formatRecipeDate = (iso: string) => new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric", timeZone: "America/Sao_Paulo" }).format(new Date(iso))
