import { themeAssetUrl as libThemeAssetUrl, type ThemeAssetInfo } from "@nandobfer/integracoes/tema"

/**
 * Arquivos de marca do app (integração "Tema", módulo `@nandobfer/integracoes/tema`): o que pode ser enviado, o padrão
 * de fábrica (em `public/brand/`) e a URL pública. Módulo PURO (cliente e servidor).
 */

export const THEME_ASSETS = ["logo", "logoClaro", "icone"] as const
export type ThemeAsset = (typeof THEME_ASSETS)[number]

export const isThemeAsset = (value: unknown): value is ThemeAsset => typeof value === "string" && (THEME_ASSETS as readonly string[]).includes(value)

export const THEME_ASSET_INFO: readonly ThemeAssetInfo[] = [
    { id: "logo", label: "Logo", description: "Logo com o nome, para fundo escuro (modo Escuro): apresentação e telas de entrada.", fallback: "/brand/logo.svg" },
    {
        id: "logoClaro",
        label: "Logo para fundo claro",
        description: "Versão do logo para o modo Claro. Sem envio, o logo principal enviado aparece escurecido.",
        fallback: "/brand/logo-claro.svg",
        lightOf: "logo",
    },
    { id: "icone", label: "Ícone (favicon)", description: "Ícone do app na aba do navegador e no menu recolhido. Prefira PNG quadrado.", fallback: "/brand/icone.svg" },
]

/** Quando cada arquivo foi enviado (ISO). Ausente = padrão de fábrica. */
export type ThemeAssetVersions = Partial<Record<ThemeAsset, string | null>>

/** Rota pública de um arquivo enviado, com a versão para o navegador não segurar o antigo. */
export const themeAssetRoute = (asset: string, version: string) => `/api/tema/assets/${asset}?v=${encodeURIComponent(version)}`

/** URL de um arquivo para a interface: o enviado (com versão) ou o padrão de fábrica. */
export function themeAssetUrl(asset: ThemeAsset, versions: ThemeAssetVersions): string {
    const version = versions[asset]
    if (version) return themeAssetRoute(asset, version)
    return THEME_ASSET_INFO.find((item) => item.id === asset)!.fallback
}

/** Cor primária de fábrica (a mesma de `--primary` no `globals.css`). */
export const DEFAULT_PRIMARY = "#ea580c"

/** Logos para os dois modos: o do Escuro e o do Claro (`null` = escurecer o do Escuro, regra `lightOf` da lib). */
export interface ThemeLogos {
    dark: string
    light: string | null
}

export function themeLogos(versions: ThemeAssetVersions): ThemeLogos {
    const light = THEME_ASSET_INFO.find((item) => item.id === "logoClaro")!
    return { dark: themeAssetUrl("logo", versions), light: libThemeAssetUrl(light, THEME_ASSET_INFO, versions, themeAssetRoute) }
}
