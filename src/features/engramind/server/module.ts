import type { EngramindChannelLabel } from "@nandobfer/integracoes/engramind"
import type { EngramindServerOptions } from "@nandobfer/integracoes/engramind/server"
import { loadAuthContext, can } from "@/lib/auth/context"
import { writeManagedSecrets } from "@/lib/integrations/managed-secrets"
import { AGENT_NAME, ENGRAMIND_AGENT_TOKEN_FIELDS, ENGRAMIND_APP, ENGRAMIND_AUDIT_ENTITY, ENGRAMIND_USER_AGENT, GLOBAL_CHANNEL, GLOBAL_CHANNEL_DESCRIPTION, GLOBAL_CHANNEL_NAME } from "../constants"
import { engramindBootstrapSteps, engramindStateStore } from "./bootstrap"
import { discardPendingWrite, flushPendingWrites, pendingWritesSummary } from "./pending-writes"

/**
 * Injeções do app no módulo `@nandobfer/integracoes/engramind`: o app e a identidade, o estado em `engramind_state`, os
 * passos da configuração automática (o agente e o canal global), as pendências (`engramind_pending_writes`), quem lê
 * a rede do app (aba Memórias) e os nomes legíveis dos canais.
 */

export const MEMORIES_FORBIDDEN_MESSAGE = "Ver a rede de memórias exige editar as integrações."

/** Rótulo legível de cada canal: o global pelo nome; os demais pela ponta do slug (nunca um id técnico solto). */
async function labelsFor(slugs: readonly string[]): Promise<Record<string, EngramindChannelLabel>> {
    const labels: Record<string, EngramindChannelLabel> = {}
    for (const slug of slugs) {
        if (slug === GLOBAL_CHANNEL) labels[slug] = { title: GLOBAL_CHANNEL_NAME, hint: GLOBAL_CHANNEL_DESCRIPTION }
        else labels[slug] = { title: slug.split("/").pop() || slug, hint: slug }
    }
    return labels
}

export const ENGRAMIND_MODULE_OPTIONS: EngramindServerOptions = {
    app: ENGRAMIND_APP,
    userAgent: ENGRAMIND_USER_AGENT,
    state: engramindStateStore,
    bootstrapSteps: engramindBootstrapSteps,
    pendingWrites: { flush: flushPendingWrites, discard: discardPendingWrite, summary: pendingWritesSummary },
    // O app ainda não lê o contexto das memórias em nenhum fluxo: nada a reportar como indisponível.
    memoryContext: async () => ({ unavailable: false, since: null, lastOkAt: null, reason: null }),
    agentTokenKeys: ENGRAMIND_AGENT_TOKEN_FIELDS.map((field) => field.key),
    primaryAgent: { tokenKey: "agentToken", label: `Token do ${AGENT_NAME}`, contextChannel: GLOBAL_CHANNEL },
    async canReadAppUniverse({ actor }) {
        return can(await loadAuthContext(actor.id), "integrations.edit")
    },
    forbiddenMessage: MEMORIES_FORBIDDEN_MESSAGE,
    labelsFor,
    writeManagedSecrets: (values, actorId) => writeManagedSecrets("engramind", values, actorId),
    publicUrlFallback: () => process.env.NEXT_PUBLIC_APP_URL,
    auditEntity: ENGRAMIND_AUDIT_ENTITY,
}
