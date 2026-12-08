import type { TemaServerOptions, ThemeStore } from "@nandobfer/integracoes/tema/server"
import { deleteFile, headFile, uploadFile } from "@nandobfer/integracoes/storage-s3/server"
import { dbConnect } from "@/lib/db"
import { Theme, THEME_ID, type ITheme } from "@/lib/db/models/Theme"
import { loggerFor } from "@/lib/logger"
import { publishAppEvent } from "@/lib/pusher/channels"
import { THEME_ASSET_INFO, themeAssetRoute } from "@/lib/theme/assets"
import { THEME_UPDATED_EVENT } from "../constants"

/**
 * Injeções do app no módulo `@nandobfer/integracoes/tema`: o documento único `theme` (versão otimista só da cor), o
 * Storage S3 da central (`brand/...`), os arquivos de marca, a rota pública dos arquivos e o aviso às telas abertas
 * (`theme-updated` em `private-app`, que recarregam o layout).
 */

const log = () => loggerFor({ module: "theme" })

async function loadDoc(): Promise<ITheme | null> {
    await dbConnect()
    return Theme.findById(THEME_ID).lean<ITheme>()
}

export const themeStore: ThemeStore = {
    async read() {
        const doc = await loadDoc()
        if (!doc) return null
        return { primaria: doc.primaria ?? null, version: doc.version ?? 0, assets: (doc.assets ?? {}) as Partial<Record<string, ITheme["assets"]["logo"]>> }
    },
    async writeColor(primaria, expectedVersion, actorId) {
        const before = await loadDoc()
        const $set = { primaria, updatedBy: actorId, updatedAt: new Date() }
        const result = before
            ? await Theme.updateOne({ _id: THEME_ID, version: expectedVersion }, { $set, $inc: { version: 1 } })
            : await Theme.updateOne({ _id: THEME_ID }, { $setOnInsert: { ...$set, assets: {}, version: 1 } }, { upsert: true })
        return before ? result.matchedCount > 0 : result.upsertedCount > 0
    },
    async writeAsset(asset, value, actorId) {
        await dbConnect()
        // Sem `$inc` da versão: ela protege só a cor (enviar um logo não invalida a cor em edição).
        await Theme.updateOne({ _id: THEME_ID }, { $set: { [`assets.${asset}`]: value, updatedBy: actorId, updatedAt: new Date() } }, { upsert: true })
    },
}

export const TEMA_MODULE_OPTIONS: TemaServerOptions = {
    store: themeStore,
    files: {
        async upload(key, body, contentType) {
            await uploadFile(key, body, contentType)
        },
        async remove(key) {
            await deleteFile(key)
        },
        async exists(key) {
            try {
                await headFile(key)
                return true
            } catch {
                return false
            }
        },
    },
    assets: THEME_ASSET_INFO,
    assetRoute: themeAssetRoute,
    keyPrefix: "brand",
    auditEntity: "Tema",
    auditEntityId: THEME_ID,
    async onThemeChanged(version) {
        try {
            await publishAppEvent(THEME_UPDATED_EVENT, { version })
        } catch (error) {
            log().warn({ err: error instanceof Error ? error.message : error }, "[theme] Falha ao avisar a mudança do tema em tempo real")
        }
    },
}
