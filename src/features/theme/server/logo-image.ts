import { readFile } from "fs/promises"
import path from "path"
import sharp from "sharp"
import { loggerFor } from "@/lib/logger"
import { THEME_ASSET_INFO, type ThemeAsset, type ThemeAssetVersions } from "@/lib/theme/assets"
import { getThemeAssetFile } from "./state"
import { readStoredFile } from "./stored-file"
import { createRenderMemo, themeMemoKey } from "./render-memo"

/** Largura máxima do logo embutido (2× a exibida): nítido sem inchar a página. */
const LOGO_WIDTH = 480

/**
 * Logos do app como data URI, para páginas que precisam abrir sem rede (página offline do app instalado,
 * FOM-9). Mesma regra da interface: o enviado; a versão para fundo claro sem envio próprio vira `null` quando o
 * principal foi enviado (a página escurece o principal); sem envio, o de fábrica.
 */
export interface ThemeLogoImages {
    /** Logo para fundo escuro (modo Escuro). `null` = indisponível (a página mostra o nome em texto). */
    logo: string | null
    /** Logo para fundo claro; `null` = escurecer o principal. */
    logoClaro: string | null
}

const log = () => loggerFor({ module: "theme" })

async function toDataUri(data: Buffer, contentType: string): Promise<string> {
    // SVG vai como está: o logo de fábrica tem o nome em `<text>`, que o navegador desenha com as fontes dele (o
    // runner Alpine não tem fontes para o sharp). Dentro de `<img>` o SVG não executa script.
    if (contentType === "image/svg+xml") return `data:image/svg+xml;base64,${data.toString("base64")}`
    const png = await sharp(data, contentType === "image/svg+xml" ? { density: 300 } : {})
        .resize({ width: LOGO_WIDTH, withoutEnlargement: true })
        .png()
        .toBuffer()
    return `data:image/png;base64,${png.toString("base64")}`
}

/** `failed`: o logo não pôde ser lido (diferente de `null` por regra, quando a interface escurece o principal). */
async function load(asset: ThemeAsset, versions: ThemeAssetVersions): Promise<{ uri: string | null; failed: boolean }> {
    const info = THEME_ASSET_INFO.find((item) => item.id === asset)!
    try {
        if (versions[asset]) {
            const stored = await getThemeAssetFile(asset)
            if (stored) return { uri: await toDataUri(await readStoredFile(stored.key), stored.contentType), failed: false }
        }
        if (info.lightOf && versions[info.lightOf as ThemeAsset]) return { uri: null, failed: false }
        return { uri: await toDataUri(await readFile(path.join(process.cwd(), "public", info.fallback)), "image/svg+xml"), failed: false }
    } catch (error) {
        log().warn({ err: error instanceof Error ? error.message : error, asset }, "[theme] Logo indisponível para a página offline")
        return { uri: null, failed: true }
    }
}

const logoMemo = createRenderMemo<ThemeLogoImages>(4)

/** Esvazia a memória dos logos (testes). */
export const clearThemeLogoMemo = () => logoMemo.clear()

/** Gerados uma vez por versão dos arquivos no processo; com falha de leitura, devolvidos sem guardar. */
export async function loadThemeLogoImages(versions: ThemeAssetVersions): Promise<ThemeLogoImages> {
    return logoMemo.get(themeMemoKey({ primaria: null, versions }, "logos"), async () => {
        const [logo, logoClaro] = await Promise.all([load("logo", versions), load("logoClaro", versions)])
        return { value: { logo: logo.uri, logoClaro: logoClaro.uri }, cacheable: !logo.failed && !logoClaro.failed }
    })
}
