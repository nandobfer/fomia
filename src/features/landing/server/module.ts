import { configureLandingServer, type LandingServerOptions, type LandingStore } from "@nandobfer/integracoes/landing/server"
import { dbConnect } from "@/lib/db"
import { LandingVersion } from "@/lib/db/models/LandingVersion"
import { logger } from "@/lib/logger"
import { userDisplayNames } from "@/features/users/server/display-names"
import { DEFAULT_LANDING_CONTENT } from "../content"
import { landingContentSchema, type LandingContent } from "../schemas"

/**
 * Injeções do app no módulo `@nandobfer/integracoes/landing`: as versões em `landing_versions` (índice único de
 * `versao`), o schema e o conteúdo de fábrica, os nomes de quem publicou e o resumo da auditoria (nunca o conteúdo
 * inteiro). Registrado no import: a página pública lê a vigente sem criar a central.
 */

const isDuplicateKey = (error: unknown) => (error as { code?: unknown } | null)?.code === 11000

export const landingStore: LandingStore = {
    async list(limit) {
        await dbConnect()
        return LandingVersion.find().sort({ versao: -1 }).limit(limit).lean()
    },
    async find(versao) {
        await dbConnect()
        return LandingVersion.findOne({ versao }).lean()
    },
    async create(record) {
        await dbConnect()
        try {
            await LandingVersion.create({ ...record, notas: record.notas ?? "" })
            return true
        } catch (error) {
            if (isDuplicateKey(error)) return false
            throw error
        }
    },
}

export const LANDING_MODULE_OPTIONS: LandingServerOptions<LandingContent> = {
    store: landingStore,
    contentSchema: landingContentSchema,
    defaultContent: DEFAULT_LANDING_CONTENT,
    publisherNames: userDisplayNames,
    auditDetails: (content) => ({
        secoes: content.secoes.map((section) => `${section.id}${section.visivel ? "" : " (escondida)"}`),
        recursos: content.recursos.itens.length,
        passos: content.passos.itens.length,
        redeNoInicio: content.particulas.redeNoInicio,
    }),
    auditEntity: "LandingPage",
    logger,
}

configureLandingServer(LANDING_MODULE_OPTIONS)
