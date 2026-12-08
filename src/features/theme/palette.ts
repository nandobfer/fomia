import { deriveTheme, THEME_BRIDGE_CSS, themeCss } from "@nandobfer/integracoes/tema"
import { DEFAULT_PRIMARY } from "@/lib/theme/assets"

/**
 * CSS do tema para o `<style>` do layout raiz: a ponte dos tokens do shadcn (os dois modos por `light-dark()`) e a
 * paleta inteira derivada da primária salva (`null` = cor de fábrica). Módulo PURO.
 */
export function themeStyles(primaria: string | null): string {
    return `${THEME_BRIDGE_CSS} ${themeCss(deriveTheme(primaria, { defaultPrimary: DEFAULT_PRIMARY }))}`
}
