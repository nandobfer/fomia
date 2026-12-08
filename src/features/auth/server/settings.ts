import { AUTH_SESSION_MAX_AGE_DAYS_DEFAULT, AUTH_SESSION_UPDATE_AGE_DAYS_DEFAULT, effectiveSignInMethods } from "@nandobfer/integracoes/auth"
import { getIntegrationConfig } from "@/lib/integrations/runtime"
import { logger } from "@/lib/logger"

/**
 * Leitura da integração "Autenticação" (`@nandobfer/integracoes/auth`) pelo Auth.js, a cada requisição: métodos de
 * entrada ligados, credenciais do Google e duração da sessão. Falha ao ler a integração nunca derruba o login por
 * senha: cai no padrão (sem Google, sessão padrão).
 */

const DAY_SECONDS = 60 * 60 * 24

export interface GoogleOAuthCredentials {
    clientId: string
    clientSecret: string
}

export interface SessionDurations {
    /** Segundos. */
    maxAge: number
    /** Segundos. */
    updateAge: number
}

export const DEFAULT_SESSION_DURATIONS: SessionDurations = {
    maxAge: AUTH_SESSION_MAX_AGE_DAYS_DEFAULT * DAY_SECONDS,
    updateAge: AUTH_SESSION_UPDATE_AGE_DAYS_DEFAULT * DAY_SECONDS,
}

export interface AuthIntegrationSettings {
    /** Entrar com e-mail e senha. Com os dois métodos desligados, a senha continua ligada (nunca trava todos). */
    emailPassword: boolean
    /** Credenciais do Google quando o método está ligado E configurado; `null` sem "Entrar com Google". */
    google: GoogleOAuthCredentials | null
    session: SessionDurations
}

const positiveDays = (value: unknown, fallback: number) => (typeof value === "number" && Number.isFinite(value) && value > 0 ? value : fallback)

export async function getAuthIntegrationSettings(): Promise<AuthIntegrationSettings> {
    try {
        const config = await getIntegrationConfig("auth")
        const clientId = config.clientId?.trim()
        const clientSecret = config.clientSecret?.trim()
        const maxAgeDays = positiveDays(config.sessionMaxAgeDays, AUTH_SESSION_MAX_AGE_DAYS_DEFAULT)
        const updateAgeDays = Math.min(positiveDays(config.sessionUpdateAgeDays, AUTH_SESSION_UPDATE_AGE_DAYS_DEFAULT), maxAgeDays)
        const methods = effectiveSignInMethods({ emailPasswordEnabled: config.emailPasswordEnabled, googleEnabled: config.googleEnabled, googleConfigured: Boolean(clientId && clientSecret) })
        return {
            emailPassword: methods.emailPassword,
            google: methods.google ? { clientId: clientId!, clientSecret: clientSecret! } : null,
            session: { maxAge: Math.round(maxAgeDays * DAY_SECONDS), updateAge: Math.round(updateAgeDays * DAY_SECONDS) },
        }
    } catch (error) {
        logger.error({ err: error }, "[auth] Configuração da integração Autenticação indisponível")
        return { emailPassword: true, google: null, session: DEFAULT_SESSION_DURATIONS }
    }
}

/** Métodos que a tela de entrada mostra. */
export async function getSignInMethods(): Promise<{ emailPassword: boolean; google: boolean }> {
    const settings = await getAuthIntegrationSettings()
    return { emailPassword: settings.emailPassword, google: settings.google !== null }
}
