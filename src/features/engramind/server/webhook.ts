import { isConsumedEvent, type DedupeStore, type WebhookEvent } from "@engramind/client/server"
import { dbConnect } from "@/lib/db"
import { loggerFor } from "@/lib/logger"
import { EngramindWebhookEvent } from "./models"

/**
 * Webhook do Engramind (`POST /api/engramind/webhook`): público, autenticado só pela assinatura (`Engramind-Signature`,
 * HMAC-SHA256 de `t + "." + corpo`, janela de 300 s; sem assinatura válida → `401` sem corpo). Evento repetido (mesmo
 * `id`, guardado 24 h em `engramind_webhook_events`) é descartado. Cada evento vira `engramind-updated` no canal da
 * integração (só o tipo); os módulos do app que lerem memórias reagem aqui (ex.: limpar o cache do contexto do canal).
 */

const log = () => loggerFor({ module: "engramind" })

const mongoDedupe: DedupeStore = {
    async seen(id) {
        try {
            await dbConnect()
            await EngramindWebhookEvent.create({ _id: id, type: "webhook", receivedAt: new Date() })
            return false
        } catch (error) {
            if ((error as { code?: number }).code === 11000) return true
            log().warn({ err: error instanceof Error ? error.message : error }, "[engramind] registro do evento do webhook falhou")
            return false
        }
    },
}

export async function onWebhookEvent(event: WebhookEvent): Promise<void> {
    if (isConsumedEvent(event.type)) return
    const { publishEngramind } = await import("@nandobfer/integracoes/engramind/server")
    await publishEngramind({ type: event.type, ...(event.channel ? { channel: event.channel } : {}) })
}

let handler: ((request: Request) => Promise<Response>) | null = null

/** Assinatura e segredo pelo módulo `@nandobfer/integracoes/engramind`; o efeito de cada evento é do app. */
export async function handleWebhook(request: Request): Promise<Response> {
    if (!handler) {
        await import("@/lib/integrations/runtime")
        const { createEngramindWebhook } = await import("@nandobfer/integracoes/engramind/server")
        handler = createEngramindWebhook({ dedupe: mongoDedupe, onEvent: onWebhookEvent })
    }
    return handler(request)
}
