import { APP_NAME, APP_SLUG } from "@/lib/app"

/**
 * Rede de memórias do app no Engramind (módulo PURO: tela e servidor). O app é consumidor (`@engramind/client`, modo
 * `app`): o agente, o canal global e o token do agente nascem na configuração automática (Integrações › Engramind)
 * pelo token de app; a gestão da rede fica no gestor do Engramind.
 *
 * Canais (slug hierárquico): `<app>/global`, as instruções que valem em todo o app. Agente novo do app: declare a
 * identidade, o campo do token e a chave do estado aqui e acrescente os passos em `server/bootstrap.ts`.
 */

export const ENGRAMIND_APP = APP_SLUG
export const ENGRAMIND_USER_AGENT = APP_SLUG

/** Agente principal do app (`<app>/assistente`). */
export const AGENT_IDENTITY = "assistente"
export const AGENT_SLUG = `${ENGRAMIND_APP}/${AGENT_IDENTITY}`
export const AGENT_NAME = `Assistente do ${APP_NAME}`
export const AGENT_DESCRIPTION = `Agente do ${APP_NAME}: lê e grava as memórias do app.`
/** Escopos do token do agente (reemitido quando diverge). */
export const AGENT_TOKEN_SCOPES = ["read", "write", "delete"] as const

export const GLOBAL_CHANNEL = `${ENGRAMIND_APP}/global`
export const GLOBAL_CHANNEL_NAME = `${APP_NAME} · global`
export const GLOBAL_CHANNEL_DESCRIPTION = `Instruções que os agentes do ${APP_NAME} seguem em todo o app.`

/** Tokens dos agentes do app no Engramind, gravados só pela configuração automática. */
export const ENGRAMIND_AGENT_TOKEN_FIELDS = [{ key: "agentToken", label: `Token do ${AGENT_NAME}` }] as const

export const ENGRAMIND_AUDIT_ENTITY = "Engramind"
