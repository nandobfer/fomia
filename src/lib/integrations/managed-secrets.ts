import { invalidateStoredIntegrations, persistence } from "@nandobfer/integracoes/server"
import { secretBox } from "@/lib/crypto/secretBox"

/**
 * Grava (cifrados) os segredos `managed` de uma integração — os que só a configuração automática da própria
 * integração escreve (ex.: tokens do Engramind). `null` limpa. O valor nunca vai para log, auditoria ou resposta.
 */
export async function writeManagedSecrets(id: string, values: Record<string, string | null>, actorId: string): Promise<void> {
    if (!secretBox.isConfigured()) throw new Error(`INTEGRATIONS_ENCRYPTION_KEY ausente: os segredos da integração ${id} não podem ser gravados`)
    await import("./runtime")
    const store = await persistence()
    if (!(await store.configs.exists(id))) await store.configs.create(id, actorId)
    const set: Record<string, unknown> = {}
    for (const [key, value] of Object.entries(values)) set[`secretValues.${key}`] = value === null ? null : secretBox.encrypt(value)
    await store.configs.set(id, set, actorId)
    invalidateStoredIntegrations()
}
