import * as termos from "@nandobfer/integracoes/termos/server"
import type { LegalVersionDto, MyLegalDto } from "@nandobfer/integracoes/termos"
import { currentLegalVersion } from "./current"

/**
 * Termos de uso e política de privacidade pelo módulo `@nandobfer/integracoes/termos`, com o armazenamento do app
 * (`./module.ts`). Cada publicação (Integrações › Termos) gera uma versão imutável; a partir dela toda conta precisa
 * aceitar a nova versão para usar o app.
 */

/** A central (e o módulo com as injeções do app) sobe no primeiro uso. */
const ready = () => import("@/lib/integrations/runtime")

/** Versão vigente (texto completo) ou `null` sem publicação. Pública: `/termos` e `/privacidade`. */
export async function getCurrentLegal(): Promise<LegalVersionDto | null> {
    await ready()
    return termos.getCurrentLegal()
}

/** Situação da conta diante da versão vigente. */
export async function getMyLegal(userId: string): Promise<MyLegalDto> {
    await ready()
    return termos.getMyLegal(userId)
}

/** Registra o aceite da versão vigente. 409 `LEGAL_VERSION_OUTDATED` se não for a vigente. */
export async function acceptLegal(versao: number, userId: string): Promise<{ versao: number; aceitoEm: string }> {
    await ready()
    return termos.acceptLegal(versao, userId, (await currentLegalVersion({ fresh: true })) ?? 0)
}
