import { createIntegrationRegistry, type IntegrationDefinition } from "@nandobfer/integracoes"
import { authIntegration } from "@nandobfer/integracoes/auth"
import { cronsIntegration } from "@nandobfer/integracoes/crons"
import { engramindIntegration } from "@nandobfer/integracoes/engramind"
import { exaIntegration } from "@nandobfer/integracoes/exa"
import { gotenbergIntegration } from "@nandobfer/integracoes/gotenberg"
import { aiCostIntegrations, aiIntegrationList, configureIa } from "@nandobfer/integracoes/ia"
import { internalApiIntegration } from "@nandobfer/integracoes/internal-api"
import { landingIntegration } from "@nandobfer/integracoes/landing"
import { perfixIntegration } from "@nandobfer/integracoes/perfix"
import { pusherIntegration } from "@nandobfer/integracoes/pusher"
import { smtpIntegration } from "@nandobfer/integracoes/smtp"
import { storageS3Integration } from "@nandobfer/integracoes/storage-s3"
import { temaIntegration } from "@nandobfer/integracoes/tema"
import { termosIntegration } from "@nandobfer/integracoes/termos"
import { APP_NAME, APP_REPOSITORY_URL } from "@/lib/app"
import { PUBLIC_API_SPEC_PATH } from "@/lib/public-api/paths"
import { ENGRAMIND_AGENT_TOKEN_FIELDS } from "@/features/engramind/constants"
import { APP_CRON_JOBS } from "./jobs"

/**
 * Registro das integrações do app — ponto ÚNICO (módulo puro: servidor e navegador). Todas vêm da biblioteca
 * `@nandobfer/integracoes`; as regras do app entram pelas opções dos adaptadores de servidor e de cliente
 * (`./server.ts`, `./client.tsx`). A ordem aqui é a ordem da lista. Integração própria do app: `defineIntegration`
 * aqui + `defineIntegrationServer` em `./server.ts` + `defineIntegrationClient` em `./client.tsx`.
 */

configureIa({
    appName: APP_NAME,
    // `User-Agent` próprio exigido pelo OpenCode Go e pelo Command Code.
    userAgent: { name: APP_NAME, url: APP_REPOSITORY_URL },
})

export const APP_INTEGRATIONS: readonly IntegrationDefinition[] = [
    authIntegration(),
    perfixIntegration(),
    temaIntegration(),
    termosIntegration(),
    landingIntegration(),
    pusherIntegration(),
    smtpIntegration({ fromPlaceholder: `${APP_NAME} <nao-responda@exemplo.com>` }),
    storageS3Integration(),
    gotenbergIntegration({ urlDescription: "Endereço que o servidor do app alcança (rede gotenberg-network)", urlPlaceholder: "http://gotenberg:3000" }),
    internalApiIntegration({ specPath: PUBLIC_API_SPEC_PATH }),
    cronsIntegration({ cronSecretDescription: "Bearer exigido pelas rotas /api/routines/*", internalBaseUrlPlaceholder: "http://127.0.0.1:3000", jobs: APP_CRON_JOBS }),
    ...aiIntegrationList(),
    engramindIntegration({ agentTokens: ENGRAMIND_AGENT_TOKEN_FIELDS }),
    exaIntegration(),
    ...aiCostIntegrations(),
]

export const integrationsRegistry = createIntegrationRegistry({ integrations: APP_INTEGRATIONS })

export const INTEGRATIONS_BASE_PATH = integrationsRegistry.basePath

/** A integração existe no registro (as criadas em tempo de execução, como `ai_custom_<slug>`, são conferidas na central). */
export const isIntegrationId = (value: string): boolean => integrationsRegistry.get(value) !== undefined

/** Caminho da página da integração (caminho próprio ou `/integracoes/<id>`). */
export const integrationPath = (id: string): string => integrationsRegistry.path(id)
