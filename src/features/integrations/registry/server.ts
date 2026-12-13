import type { IntegrationServerAdapter } from "@nandobfer/integracoes/server"
import { authServer } from "@nandobfer/integracoes/auth/server"
import { engramindServer } from "@nandobfer/integracoes/engramind/server"
import { exaServer } from "@nandobfer/integracoes/exa/server"
import { gotenbergServer } from "@nandobfer/integracoes/gotenberg/server"
import { landingServer } from "@nandobfer/integracoes/landing/server"
import { aiAgentsTester } from "@nandobfer/integracoes/ia/agents/server"
import { aiCostServerAdapters, aiServerAdapters } from "@nandobfer/integracoes/ia/server"
import { perfixServer } from "@nandobfer/integracoes/perfix/server"
import { pusherServer } from "@nandobfer/integracoes/pusher/server"
import { smtpServer } from "@nandobfer/integracoes/smtp/server"
import { storageS3Server } from "@nandobfer/integracoes/storage-s3/server"
import { temaServer } from "@nandobfer/integracoes/tema/server"
import { termosServer } from "@nandobfer/integracoes/termos/server"
import { APP_USER_AGENT } from "@/lib/app"
import { ENGRAMIND_MODULE_OPTIONS } from "@/features/engramind/server/module"
import { LANDING_MODULE_OPTIONS } from "@/features/landing/server/module"
import { TERMOS_MODULE_OPTIONS } from "@/features/legal/server/module"
import { PERFIX_MODULE_OPTIONS } from "@/features/roles/server/perfix-module"
import { TEMA_MODULE_OPTIONS } from "@/features/theme/server/module"
import { APP_SCHEDULER_TICK_HOOKS, cronsAdapter } from "../adapters/crons.server"
import { internalApiAdapter } from "../adapters/internal-api.server"

/**
 * Partes de servidor das integrações do app (testes, rotas, rotinas e ganchos), ligadas às definições de
 * `definitions.ts` pelo `id`. As regras do app entram pelas opções de cada módulo. Consumido só por
 * `src/lib/integrations/runtime.ts`.
 */
export const APP_SERVER_ADAPTERS: readonly IntegrationServerAdapter[] = [
    authServer(),
    perfixServer(PERFIX_MODULE_OPTIONS),
    temaServer(TEMA_MODULE_OPTIONS),
    termosServer(TERMOS_MODULE_OPTIONS),
    landingServer(LANDING_MODULE_OPTIONS),
    pusherServer(),
    smtpServer(),
    storageS3Server(),
    gotenbergServer(),
    internalApiAdapter,
    cronsAdapter,
    // Teste do hub "Agentes": disponibilidade do Agente de Despensa e do Agente Chef (sem gerar: nada é gasto no teste).
    ...aiServerAdapters({
        agentsTester: aiAgentsTester(async () => [await (await import("@/features/despensa/server/agent-settings")).pantryAgentCheck(), await (await import("@/features/receitas/server/agent-settings")).chefAgentCheck()]),
    }),
    engramindServer(ENGRAMIND_MODULE_OPTIONS),
    exaServer({ userAgent: APP_USER_AGENT }),
    ...aiCostServerAdapters(),
]

export { APP_SCHEDULER_TICK_HOOKS }
