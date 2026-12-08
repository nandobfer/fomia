import type { LegalStore, TermosServerOptions } from "@nandobfer/integracoes/termos/server"
import { Types } from "mongoose"
import { dbConnect } from "@/lib/db"
import { LegalVersion } from "@/lib/db/models/LegalVersion"
import { User, type IUser } from "@/lib/db/models/User"
import { userDisplayNames } from "@/features/users/server/display-names"
import { resetLegalVersionCache } from "./current"

/**
 * Injeções do app no módulo `@nandobfer/integracoes/termos`: as versões em `legal_versions` (índice único de `versao`),
 * o aceite em `users.aceiteTermos` (só conta ativa), os nomes de quem publicou e a limpeza do cache da versão vigente
 * usado pela guarda de aceite. Auditoria: `Termos` (publicação) e `Usuario` (aceite).
 */

const isDuplicateKey = (error: unknown) => (error as { code?: unknown } | null)?.code === 11000

export const legalStore: LegalStore = {
    async list(limit) {
        await dbConnect()
        return LegalVersion.find().sort({ versao: -1 }).limit(limit).lean()
    },
    async find(versao) {
        await dbConnect()
        return LegalVersion.findOne({ versao }).lean()
    },
    async create(record) {
        await dbConnect()
        try {
            await LegalVersion.create({ ...record, notas: record.notas ?? "" })
            return true
        } catch (error) {
            if (isDuplicateKey(error)) return false
            throw error
        }
    },
    async readAcceptance(userId) {
        if (!Types.ObjectId.isValid(userId)) return null
        await dbConnect()
        const user = await User.findById(userId).select({ aceiteTermos: 1 }).lean<IUser>()
        return user?.aceiteTermos?.versao ? { versao: user.aceiteTermos.versao, aceitoEm: user.aceiteTermos.aceitoEm } : null
    },
    async writeAcceptance(userId, versao, at) {
        if (!Types.ObjectId.isValid(userId)) return false
        await dbConnect()
        const result = await User.updateOne({ _id: userId, ativo: { $ne: false } }, { $set: { aceiteTermos: { versao, aceitoEm: at } } })
        return result.matchedCount > 0
    },
}

export const TERMOS_MODULE_OPTIONS: TermosServerOptions = {
    store: legalStore,
    publisherNames: userDisplayNames,
    onPublished: () => resetLegalVersionCache(),
    auditEntity: "Termos",
    acceptAuditEntity: "Usuario",
}
