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

/** Padrão de fábrica, fonte única de todas as variantes (rastreado no build pelo `next.config.ts`). */
export const FACTORY_PWA_ICON = path.join(process.cwd(), "public", "brand", "icone.svg")

/**
 * Geometria do maskable de fábrica, derivada do mesmo SVG: o fundo (primeiro `<rect>`) perde o arredondamento e vira
 * quadrado cheio, para o `extend: copy` continuar a cor até o canto em vez de replicar os cantos arredondados.
 */
export function squareBackground(svg: string): string {
    return svg.replace(/<rect\b[^>]*>/, (rect) => rect.replace(/\s+r[xy]="[^"]*"/g, ""))
}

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
    const svg = await readFile(FACTORY_PWA_ICON, "utf8")
    return { data: Buffer.from(PWA_ICON_VARIANTS[variant].maskable ? squareBackground(svg) : svg), contentType: "image/svg+xml" }
}

/** PNG gerado; `degraded` = o de fábrica no lugar do enviado ilegível (substituto temporário, nunca em cache longo). */
export interface RenderedPwaIcon {
    png: Buffer
    degraded: boolean
}

const iconMemo = createRenderMemo<RenderedPwaIcon>()

/** Esvazia a memória dos ícones (testes). */
export const clearPwaIconMemo = () => iconMemo.clear()

/**
 * PNG da variante, gerado uma vez por (tema, variante) no processo. Arquivo enviado ilegível ou fora do storage → o
 * de fábrica, com aviso no log (e sem guardar, para tentar o enviado de novo no próximo pedido).
 */
export async function renderPwaIcon(variant: PwaIconVariantName, state: PwaThemeState): Promise<RenderedPwaIcon> {
    return iconMemo.get(themeMemoKey(state, variant), async () => {
        const background = pwaManifestColor(state.primaria)
        if (state.versions.icone) {
            try {
                const stored = await getThemeAssetFile("icone")
                if (stored) return { value: { png: await render({ data: await readStoredFile(stored.key), contentType: stored.contentType }, variant, background), degraded: false }, cacheable: true }
            } catch (error) {
                log().warn({ err: error instanceof Error ? error.message : error, variant }, "[theme] Ícone enviado ilegível; usando o de fábrica no app instalado")
            }
            return { value: { png: await render(await factorySource(variant), variant, background), degraded: true }, cacheable: false }
        }
        return { value: { png: await render(await factorySource(variant), variant, background), degraded: false }, cacheable: true }
    })
}
