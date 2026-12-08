import { cache } from "react"
import * as tema from "@nandobfer/integracoes/tema/server"
import { dbConnect } from "@/lib/db"
import { Theme, THEME_ID, type ITheme } from "@/lib/db/models/Theme"
import { loggerFor } from "@/lib/logger"
import { THEME_ASSETS, type ThemeAsset, type ThemeAssetVersions } from "@/lib/theme/assets"

/** O que o layout raiz precisa: a cor (ou `null`) e a versão de cada arquivo enviado. */
export interface ThemeState {
    primaria: string | null
    versions: ThemeAssetVersions
}

const EMPTY_STATE: ThemeState = { primaria: null, versions: {} }

function versionsOf(doc: Pick<ITheme, "assets"> | null): ThemeAssetVersions {
    const versions: ThemeAssetVersions = {}
    for (const asset of THEME_ASSETS) {
        const stored = doc?.assets?.[asset]
        if (stored?.key) versions[asset] = new Date(stored.atualizadoEm).toISOString()
    }
    return versions
}

/**
 * Tema salvo, lido uma vez por requisição (sem o cache de 30 s das integrações, para o aviso em tempo real já trazer o
 * novo). Nunca lança: banco fora do ar = tema de fábrica.
 */
export const getThemeState = cache(async (): Promise<ThemeState> => {
    try {
        await dbConnect()
        const doc = await Theme.findById(THEME_ID).lean<ITheme>()
        return { primaria: doc?.primaria ?? null, versions: versionsOf(doc) }
    } catch (error) {
        loggerFor({ module: "theme" }).warn({ err: error instanceof Error ? error.message : error }, "[theme] Tema indisponível; usando o de fábrica")
        return EMPTY_STATE
    }
})

/** Arquivo enviado para a rota pública (`null` = vale o padrão de fábrica). */
export async function getThemeAssetFile(asset: ThemeAsset): Promise<{ key: string; contentType: string } | null> {
    await import("@/lib/integrations/runtime")
    return tema.getThemeAssetFile(asset)
}
