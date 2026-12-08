import type { AuthValues } from "@nandobfer/integracoes/auth"
import type { CronsValues } from "@nandobfer/integracoes/crons"
import type { ExaValues } from "@nandobfer/integracoes/exa"
import type { GotenbergValues } from "@nandobfer/integracoes/gotenberg"
import type { AiIntegrationConfigMap } from "@nandobfer/integracoes/ia"
import type { PusherValues } from "@nandobfer/integracoes/pusher"
import type { SmtpValues } from "@nandobfer/integracoes/smtp"
import type { StorageS3Values } from "@nandobfer/integracoes/storage-s3"

/**
 * Valores resolvidos de cada integração do app (`getIntegrationConfig("auth")` tipado). Campos privados também
 * aparecem aqui — só no servidor; nunca serialize para o cliente.
 */
export interface IntegrationConfigMap extends AiIntegrationConfigMap {
    [id: string]: Record<string, unknown>
    auth: AuthValues
    pusher: PusherValues
    smtp: SmtpValues
    storage_s3: StorageS3Values
    gotenberg: GotenbergValues
    crons: CronsValues
    internal_api: Record<string, never>
    exa: ExaValues
    perfix: Record<string, never>
    tema: Record<string, never>
    termos: Record<string, never>
    landing: Record<string, never>
    engramind: { baseUrl?: string; publicAppUrl?: string; appToken?: string; webhookSecret?: string; agentToken?: string }
}
