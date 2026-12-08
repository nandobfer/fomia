import { after } from "next/server"
import { createIntegrationsServer, createSecretBox, extendPersistence, type IntegrationsLogger, type SecretBox, type ResolvedIntegration as LibResolvedIntegration } from "@nandobfer/integracoes/server"
import { pusherRealtime } from "@nandobfer/integracoes/pusher/server"
import * as appSecretBox from "@/lib/crypto/secretBox"
import { dbConnect, recordAudit } from "@/lib/db"
import * as instance from "@/lib/instance"
import * as appLogger from "@/lib/logger"
import * as appChannels from "@/lib/pusher/channels"
import { serverChannel } from "@/lib/pusher/server-namespace"
import type { AcaoAuditoria } from "@/lib/db/models/AuditLog"
import { integrationsRegistry } from "@/features/integrations/registry/definitions"
import { APP_SCHEDULER_TICK_HOOKS, APP_SERVER_ADAPTERS } from "@/features/integrations/registry/server"
import type { IntegrationConfigMap } from "@/features/integrations/registry/config-map"
import { authorizeIntegrationRequest, integrationPermissions } from "./authorize"

/**
 * Instância da central de integrações (`@nandobfer/integracoes`) no servidor — criada UMA vez por processo, no primeiro
 * import (o `instrumentation.ts` e `./server.ts` importam este módulo). Injeta os serviços centrais do app: banco, cofre
 * (`INTEGRATIONS_ENCRYPTION_KEY`), auditoria, Pino, Pusher, a autorização pelo Perfix e a guarda da prévia (agendador
 * desligado com `APP_PREVIEW=1`).
 */

/** Cofre do app; sem ele (módulo parcial nos testes), um cofre sem chave (fail-closed). */
const fallbackBox = createSecretBox({ key: () => undefined })
function box(): SecretBox {
    return readOptional(() => appSecretBox.secretBox) ?? fallbackBox
}

/** Lê um valor do app sem derrubar a central quando ele falta (módulo parcial nos testes). */
function readOptional<T>(read: () => T): T | undefined {
    try {
        return read()
    } catch {
        return undefined
    }
}

/** Logger Pino do app para a central, lido a cada chamada (o módulo pode ser trocado nos testes). */
function centralLogger(): IntegrationsLogger {
    const call = (level: keyof IntegrationsLogger) => (obj: unknown, msg?: string) => {
        try {
            const target = appLogger.logger as unknown as IntegrationsLogger
            ;(target[level] ?? target.info).call(target, obj, msg)
        } catch {
            // sem logger (teste com `@/lib/logger` parcial): segue sem registrar
        }
    }
    return { info: call("info"), warn: call("warn"), error: call("error"), debug: call("debug") }
}

/** Testes (Vitest): sem configuração salva — cada integração resolve pelos padrões (`APP_INTEGRATIONS_STORE=memory`). */
const MEMORY_STORE = process.env.APP_INTEGRATIONS_STORE === "memory"

export const integrations = createIntegrationsServer<IntegrationConfigMap>({
    registry: integrationsRegistry,
    adapters: MEMORY_STORE ? APP_SERVER_ADAPTERS.map((adapter) => (adapter.dynamicChildren ? { ...adapter, dynamicChildren: async () => [] } : adapter)) : APP_SERVER_ADAPTERS,
    connect: async () => {
        await dbConnect()
    },
    secretBox: {
        isConfigured: () => box().isConfigured(),
        fingerprint: () => box().fingerprint(),
        deriveSubkey: (purpose) => box().deriveSubkey(purpose),
        encrypt: (plain) => box().encrypt(plain),
        decrypt: (encrypted) => box().decrypt(encrypted),
    },
    audit: (entry) => recordAudit({ ...entry, acao: entry.acao as AcaoAuditoria }),
    logger: centralLogger(),
    // Canais da central no espaço de nomes da instância: status, debug e eventos das integrações.
    realtime: {
        ...pusherRealtime,
        trigger: (channel, event, data) => pusherRealtime.trigger(serverChannel(channel), event, data),
        publishAppEvent: (event, payload) => appChannels.publishAppEvent(event as never, payload as never),
    },
    authorize: authorizeIntegrationRequest,
    permissions: integrationPermissions,
    basePath: process.env.NEXT_PUBLIC_BASE_PATH,
    port: process.env.PORT,
    isSchedulerDisabled: () => readOptional(() => instance.isPreviewInstance()) === true,
    schedulerTickHooks: APP_SCHEDULER_TICK_HOOKS,
    afterResponse: (task) => after(task),
    systemActorId: "system",
    ...(MEMORY_STORE ? { persistence: extendPersistence({ configs: { list: async () => [] } }) } : {}),
    instanceId: readOptional(() => instance.INSTANCE_ID),
})

export type ResolvedIntegration<Id extends string = string> = LibResolvedIntegration<IntegrationConfigMap[Id]> & { id: Id }

/** Configuração resolvida (banco → ambiente → padrão), tipada pelo mapa do app. */
export const getIntegration = <Id extends string>(id: Id) => integrations.getIntegration(id) as Promise<ResolvedIntegration<Id>>

/** Só os valores resolvidos. */
export const getIntegrationConfig = <Id extends string>(id: Id): Promise<IntegrationConfigMap[Id]> => integrations.getIntegrationConfig(id)
