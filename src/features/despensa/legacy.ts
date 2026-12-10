import { LEGACY_PANTRY_UNITS, type LegacyPantryUnit } from "./constants"
import type { Packaging } from "./units"

/**
 * Formato antigo do item (antes da FOM-3: um único par `quantidade` + `unidade`) → embalagens × conteúdo (módulo PURO).
 * Usado só pela migração, para os itens e para as propostas de conferências abertas.
 *
 * - "unidade": a mesma quantidade de unidades, sem conteúdo;
 * - g, kg, ml ou L com quantidade maior que zero: 1 unidade com esse conteúdo ("96 g" → "1 unidade de 96 g");
 * - quantidade zero (em falta): 0 unidade, sem conteúdo.
 */
export function legacyToPackaging(quantidade: number, unidade: string | null | undefined): Packaging & { quantidade: number } {
    const unit: LegacyPantryUnit = (LEGACY_PANTRY_UNITS as readonly string[]).includes(unidade ?? "") ? (unidade as LegacyPantryUnit) : "unidade"
    const safe = Number.isFinite(quantidade) && quantidade > 0 ? quantidade : 0
    if (unit === "unidade" || safe === 0) return { quantidade: safe, embalagem: "unidade", conteudoValor: null, conteudoUnidade: null }
    return { quantidade: 1, embalagem: "unidade", conteudoValor: safe, conteudoUnidade: unit }
}
