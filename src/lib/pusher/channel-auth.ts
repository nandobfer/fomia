/**
 * Regras de autorização dos canais privados do Pusher (nomes LÓGICOS). Só canais CONHECIDOS são autorizados:
 * - `private-app`: qualquer conta logada com os termos aceitos;
 * - `private-integration-{id}`: quem pode ver as integrações (`integrations.view`), e só de uma integração que existe
 *   (as do registro e as criadas em tempo de execução, como `ai_custom_<slug>`, conferidas na central);
 * - `private-user-{userId}`: a própria conta.
 *
 * Canal novo exige uma regra aqui.
 */

import { isIntegrationId } from "@/features/integrations/registry/definitions"
import { can, type AuthContext } from "@/lib/auth/context"
import { appChannel, INTEGRATION_CHANNEL_PREFIX, USER_CHANNEL_PREFIX } from "./channel-names"

export type ParsedChannel = { kind: "app" } | { kind: "integration"; integrationId: string } | { kind: "user"; userId: string } | { kind: "unknown" }

export function parseChannel(channel: string): ParsedChannel {
    if (channel === appChannel()) return { kind: "app" }
    if (channel.startsWith(INTEGRATION_CHANNEL_PREFIX)) return { kind: "integration", integrationId: channel.slice(INTEGRATION_CHANNEL_PREFIX.length) }
    if (channel.startsWith(USER_CHANNEL_PREFIX)) return { kind: "user", userId: channel.slice(USER_CHANNEL_PREFIX.length) }
    return { kind: "unknown" }
}

export interface ChannelAuthDeps {
    /** A integração existe (fixa ou criada em tempo de execução)? */
    integrationExists?: (id: string) => Promise<boolean>
}

async function integrationExists(id: string): Promise<boolean> {
    if (isIntegrationId(id)) return true
    await import("@/lib/integrations/runtime")
    const { getDefinition } = await import("@nandobfer/integracoes/server")
    return (await getDefinition(id)) !== undefined
}

/**
 * Autoriza a assinatura do canal conforme o contexto da sessão (`null` = sem sessão). Quem chama já conferiu o aceite
 * dos termos.
 */
export async function isChannelAuthorized(channel: string, auth: AuthContext | null, deps: ChannelAuthDeps = {}): Promise<boolean> {
    if (!auth) return false
    const parsed = parseChannel(channel)
    switch (parsed.kind) {
        case "app":
            return true
        case "integration":
            if (!parsed.integrationId || !can(auth, "integrations.view")) return false
            return (deps.integrationExists ?? integrationExists)(parsed.integrationId)
        case "user":
            return parsed.userId === auth.userId
        default:
            return false
    }
}
