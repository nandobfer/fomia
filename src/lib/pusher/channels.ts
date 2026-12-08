/**
 * Publicação de eventos — SOMENTE SERVIDOR (depois de persistir e auditar). Payloads mínimos (ids e
 * o que mudou). Código de cliente deve importar os nomes de `./channel-names`, nunca este módulo
 * (ele puxa Mongoose via configuração das integrações).
 */

import { logger } from "@/lib/logger"
import { appChannel, userChannel } from "./channel-names"
import { serverChannel } from "./server-namespace"

export { appChannel, integrationChannel, userChannel } from "./channel-names"

/**
 * Publica no canal do app. Nunca lança: falha de tempo real é logada e não desfaz a mutação já
 * persistida.
 */
export async function publishAppEvent(event: string, payload: Record<string, unknown>): Promise<void> {
    await publishToChannels([appChannel()], event, payload)
}

/** Publica no canal de uma conta (avisos só dela). */
export async function publishUserEvent(userId: string, event: string, payload: Record<string, unknown>): Promise<void> {
    await publishToChannels([userChannel(userId)], event, payload)
}

export async function publishToChannels(channels: string[], event: string, payload: Record<string, unknown>): Promise<void> {
    if (channels.length === 0) return
    try {
        const { isPusherServerConfigured, pusher } = await import("./server")
        if (!(await isPusherServerConfigured())) return
        // Nome físico no espaço de nomes da instância . O Pusher aceita até 100 canais por trigger.
        const physical = channels.map(serverChannel)
        for (let i = 0; i < physical.length; i += 100) {
            await pusher.trigger(physical.slice(i, i + 100), event, payload)
        }
    } catch (error) {
        logger.warn({ err: error, event, channels }, "[pusher] Falha ao publicar evento")
    }
}
