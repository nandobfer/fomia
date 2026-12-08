/**
 * Configuração pública do cliente Pusher (key, modo e cluster ou URL), com fallback para os valores do
 * servidor quando os campos "do cliente" estão vazios. Nunca lança.
 */
import "@/lib/integrations/runtime"
import { getPusherPublicConfig } from "@nandobfer/integracoes/pusher/server"
import type { PusherClientConfig } from "./client"
import { serverChannelNamespace } from "./server-namespace"

export { getPusherPublicConfig }

/** O que o layout raiz entrega ao navegador: a config pública e o espaço de nomes dos canais desta instância. */
export async function getPusherClientConfig(): Promise<PusherClientConfig> {
    return { ...(await getPusherPublicConfig()), namespace: serverChannelNamespace() }
}
