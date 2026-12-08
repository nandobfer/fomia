import { dbConnect } from "@/lib/db"
import { LegalVersion } from "@/lib/db/models/LegalVersion"

/**
 * Versão vigente dos termos (a de maior `versao`; `null` sem publicação), com cache curto por processo: é lida em
 * toda tela do app (aceite obrigatório). A publicação neste processo limpa o cache (`onPublished`).
 */

export const LEGAL_VERSION_TTL_MS = 10_000

let cached: { versao: number | null; at: number } | null = null

export function resetLegalVersionCache(): void {
    cached = null
}

/** `fresh` ignora o cache (publicar, aceitar, cadastrar). */
export async function currentLegalVersion({ fresh = false }: { fresh?: boolean } = {}): Promise<number | null> {
    if (!fresh && cached && Date.now() - cached.at < LEGAL_VERSION_TTL_MS) return cached.versao
    await dbConnect()
    const latest = await LegalVersion.findOne().sort({ versao: -1 }).select({ versao: 1 }).lean()
    const versao = latest?.versao ?? null
    cached = { versao, at: Date.now() }
    return versao
}

/** A conta ainda precisa aceitar a versão vigente? */
export async function isTermsAcceptancePending(aceiteTermosVersao: number | null): Promise<boolean> {
    const versao = await currentLegalVersion()
    return versao !== null && aceiteTermosVersao !== versao
}
