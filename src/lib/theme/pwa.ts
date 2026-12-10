/**
 * App instalável (PWA, FOM-9): identidade, ícones e cores do FomIA instalado no celular, a partir da integração Tema
 * (ícone e cor primária). Módulo PURO: usado pelo manifest, pelo layout raiz, pela rota dos ícones e pelos componentes
 * de cliente do PWA. Padrão do Zaturno (ZC-49), com o subcaminho público (`basePath`) do Opex (OPE-196).
 */

import type { MetadataRoute } from "next"
import { deriveTheme, type ThemeMode } from "@nandobfer/integracoes/tema"
import { APP_DESCRIPTION, APP_NAME } from "@/lib/app"
import { BASE_PATH, withBasePath } from "@/lib/base-path"
import { APP_HOME_PATH } from "@/lib/auth/paths"
import { DEFAULT_PRIMARY, themeAssetUrl, type ThemeAssetVersions } from "./assets"

export const PWA_NAME = APP_NAME
export const PWA_SHORT_NAME = APP_NAME
export const PWA_DESCRIPTION = APP_DESCRIPTION

/** Identidade fixa do app instalado: trocar o início do app não pode virar "outro app" no celular. */
export const pwaAppId = (basePath: string = BASE_PATH) => withBasePath("/", basePath)

export interface PwaIconVariant {
    size: number
    /** Ícone com área segura (o sistema recorta em círculo, gota ou quadrado arredondado). */
    maskable: boolean
}

export const PWA_ICON_VARIANTS = {
    "192": { size: 192, maskable: false },
    "512": { size: 512, maskable: false },
    "maskable-512": { size: 512, maskable: true },
    "apple-180": { size: 180, maskable: false },
} as const satisfies Record<string, PwaIconVariant>

export type PwaIconVariantName = keyof typeof PWA_ICON_VARIANTS

export const isPwaIconVariant = (value: unknown): value is PwaIconVariantName => typeof value === "string" && Object.hasOwn(PWA_ICON_VARIANTS, value)

/** Fração do lado ocupada pelo ícone no maskable: a área segura da especificação é o círculo de 80%. */
export const MASKABLE_SAFE_ZONE = 0.8

/** Versão do build (fixada no `next.config.ts`); fora do build, "dev". */
export const appBuildId = (): string => process.env.APP_BUILD_ID || "dev"

/** O que o PWA usa do Tema: a cor primária e a versão de cada arquivo enviado. */
export interface PwaThemeState {
    primaria: string | null
    versions: ThemeAssetVersions
}

/** Hash curto e estável (djb2) para carimbar versões. */
function shortHash(value: string): string {
    let hash = 5381
    for (let index = 0; index < value.length; index++) hash = ((hash << 5) + hash + value.charCodeAt(index)) >>> 0
    return hash.toString(36)
}

/**
 * URL do ícone PWA: com ícone enviado no Tema, a versão do envio; sem envio, a do build (o de fábrica só muda com
 * deploy); e sempre um carimbo da primária, que pinta o fundo do ícone. Trocar o ícone ou a cor muda a URL, então o
 * arquivo pode ficar em cache por um ano.
 */
export function pwaIconRoute(variant: PwaIconVariantName, theme: PwaThemeState, buildId = appBuildId(), basePath: string = BASE_PATH): string {
    const icon = theme.versions.icone ? theme.versions.icone : `fabrica-${buildId}`
    const version = `${icon}.${shortHash(theme.primaria ?? "")}`
    return withBasePath(`/api/tema/pwa-icon/${variant}?v=${encodeURIComponent(version)}`, basePath)
}

/**
 * Ícones do `<head>`: o favicon (arquivo do Tema ou o de fábrica, como antes) e o `apple-touch-icon` gerado do Tema
 * (180 × 180, opaco), sempre na URL versionada pelo ícone e pela primária.
 */
export function themeIcons(theme: PwaThemeState, buildId = appBuildId(), basePath: string = BASE_PATH): { icon: string; apple: string } {
    // URLs da metadata não recebem o `basePath` do Next sozinhas (só as convenções de arquivo, como o manifest).
    return { icon: withBasePath(themeAssetUrl("icone", theme.versions), basePath), apple: pwaIconRoute("apple-180", theme, buildId, basePath) }
}

const derived = (primaria: string | null) => deriveTheme(primaria, { defaultPrimary: DEFAULT_PRIMARY })

/**
 * Cor da barra do sistema em cada modo da pessoa: o fundo da tela (`--background` = `elevation-surface`), que é também
 * o do cabeçalho do celular e da faixa do notch.
 */
export function pwaThemeColors(primaria: string | null): Record<ThemeMode, string> {
    const surface = derived(primaria).neutrals["elevation-surface"]
    return { light: surface.light, dark: surface.dark }
}

export const themeColorFor = (mode: ThemeMode, primaria: string | null): string => pwaThemeColors(primaria)[mode]

/** Fundo da splash e barra do app no manifest: o fundo do modo Escuro (o padrão do app), para a splash se misturar. */
export const pwaManifestColor = (primaria: string | null): string => pwaThemeColors(primaria).dark

/** Versão aceita na URL do service worker (e no nome do cache). */
export const PWA_VERSION_PATTERN = /^[\w.-]{1,80}$/

/**
 * Versão do service worker: build + carimbo do tema (primária e versões dos arquivos). Mudar qualquer um dos dois
 * muda a URL do service worker, que é reinstalado e refaz a página offline.
 */
export function pwaVersionStamp(state: PwaThemeState, buildId = appBuildId()): string {
    const versions = Object.entries(state.versions)
        .filter(([, value]) => Boolean(value))
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([asset, value]) => `${asset}=${value}`)
        .join("&")
    const safeBuild = buildId.replace(/[^\w-]/g, "").slice(0, 40) || "dev"
    return `${safeBuild}.${shortHash(`${state.primaria ?? ""}|${versions}`)}`
}

/**
 * `/manifest.webmanifest`: abre no início do app (`/inicio`; sem sessão, o proxy leva à entrada), escopo no app
 * inteiro, ícones gerados do Tema.
 */
export function buildManifest(theme: PwaThemeState, basePath: string = BASE_PATH, buildId = appBuildId()): MetadataRoute.Manifest {
    const color = pwaManifestColor(theme.primaria)
    const icon = (variant: PwaIconVariantName) => pwaIconRoute(variant, theme, buildId, basePath)
    return {
        id: pwaAppId(basePath),
        name: PWA_NAME,
        short_name: PWA_SHORT_NAME,
        description: PWA_DESCRIPTION,
        lang: "pt-BR",
        dir: "ltr",
        start_url: withBasePath(APP_HOME_PATH, basePath),
        scope: withBasePath("/", basePath),
        display: "standalone",
        categories: ["food", "lifestyle"],
        theme_color: color,
        background_color: color,
        icons: [
            { src: icon("192"), sizes: "192x192", type: "image/png", purpose: "any" },
            { src: icon("512"), sizes: "512x512", type: "image/png", purpose: "any" },
            { src: icon("maskable-512"), sizes: "512x512", type: "image/png", purpose: "maskable" },
        ],
    }
}
