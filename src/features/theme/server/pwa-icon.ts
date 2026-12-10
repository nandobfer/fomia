import { readFile } from "fs/promises"
import path from "path"
import sharp from "sharp"
import { loggerFor } from "@/lib/logger"
import { MASKABLE_SAFE_ZONE, pwaManifestColor, PWA_ICON_VARIANTS, type PwaIconVariantName, type PwaThemeState } from "@/lib/theme/pwa"
import { getThemeAssetFile } from "./state"
import { readStoredFile } from "./stored-file"
import { createRenderMemo, themeMemoKey } from "./render-memo"

/**
 * Ícones do app instalado (FOM-9, padrão do Zaturno ZC-49): PNG no tamanho pedido, a partir do ícone enviado na
 * integração Tema ou do de fábrica. O maskable encaixa o ícone na área segura (80% do lado) e continua a borda até o
 * canto, para o recorte do Android (círculo, gota) nunca cortar o desenho.
 */

/** Padrões de fábrica (rastreados no build pelo `next.config.ts`). */
export const FACTORY_PWA_ICON = path.join(process.cwd(), "public", "brand", "icone.svg")
/** O mesmo desenho em quadrado cheio: o `extend: copy` do maskable não replica os cantos arredondados do favicon. */
export const FACTORY_MASKABLE_ICON = path.join(process.cwd(), "public", "brand", "icone-maskable.svg")

interface IconSource {
    data: Buffer
    contentType: string
}

const log = () => loggerFor({ module: "theme" })

/** Qualquer formato aceito no Tema → PNG quadrado `size`, transparência sobre `background`. */
async function squarePng(source: IconSource, size: number, background: string): Promise<Buffer> {
    return sharp(source.data, source.contentType === "image/svg+xml" ? { density: 300 } : {})
        .resize(size, size, { fit: "contain", background })
        .flatten({ background })
        .png()
        .toBuffer()
}

async function maskablePng(source: IconSource, size: number, background: string): Promise<Buffer> {
    const inner = Math.round(size * MASKABLE_SAFE_ZONE)
    const before = Math.floor((size - inner) / 2)
    const after = size - inner - before
    const icon = await squarePng(source, inner, background)
    return sharp(icon).extend({ top: before, bottom: after, left: before, right: after, extendWith: "copy" }).png().toBuffer()
}

async function render(source: IconSource, variant: PwaIconVariantName, background: string): Promise<Buffer> {
    const { size, maskable } = PWA_ICON_VARIANTS[variant]
    return maskable ? maskablePng(source, size, background) : squarePng(source, size, background)
}

async function factorySource(variant: PwaIconVariantName): Promise<IconSource> {
    const file = PWA_ICON_VARIANTS[variant].maskable ? FACTORY_MASKABLE_ICON : FACTORY_PWA_ICON
    return { data: await readFile(file), contentType: "image/svg+xml" }
}

const iconMemo = createRenderMemo<Buffer>()

/** Esvazia a memória dos ícones (testes). */
export const clearPwaIconMemo = () => iconMemo.clear()

/**
 * PNG da variante, gerado uma vez por (tema, variante) no processo. Arquivo enviado ilegível ou fora do storage → o
 * de fábrica, com aviso no log (e sem guardar, para tentar o enviado de novo no próximo pedido).
 */
export async function renderPwaIcon(variant: PwaIconVariantName, state: PwaThemeState): Promise<Buffer> {
    return iconMemo.get(themeMemoKey(state, variant), async () => {
        const background = pwaManifestColor(state.primaria)
        if (state.versions.icone) {
            try {
                const stored = await getThemeAssetFile("icone")
                if (stored) return { value: await render({ data: await readStoredFile(stored.key), contentType: stored.contentType }, variant, background), cacheable: true }
            } catch (error) {
                log().warn({ err: error instanceof Error ? error.message : error, variant }, "[theme] Ícone enviado ilegível; usando o de fábrica no app instalado")
            }
            return { value: await render(await factorySource(variant), variant, background), cacheable: false }
        }
        return { value: await render(await factorySource(variant), variant, background), cacheable: true }
    })
}
