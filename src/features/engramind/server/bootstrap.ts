import type { EngramindClient } from "@engramind/client/server"
import {
    agentStep,
    agentTokenStep,
    appTokenStep,
    ensureAgentChannel,
    webhookStep,
    type BootstrapStepDef,
    type BootstrapStepResult,
    type EngramindAgentDescriptor,
    type EngramindStateStore,
} from "@nandobfer/integracoes/engramind/server"
import { dbConnect } from "@/lib/db"
import { AGENT_DESCRIPTION, AGENT_IDENTITY, AGENT_NAME, AGENT_SLUG, AGENT_TOKEN_SCOPES, ENGRAMIND_USER_AGENT, GLOBAL_CHANNEL, GLOBAL_CHANNEL_DESCRIPTION, GLOBAL_CHANNEL_NAME } from "../constants"
import { ENGRAMIND_STATE_ID, EngramindState } from "./models"

/**
 * Configuração automática da rede do app no Engramind (idempotente; "Repetir configuração automática"), pelo motor do
 * módulo `@nandobfer/integracoes/engramind` (trava entre instâncias, auditoria e log de cada passo, troca condicional
 * do token e o webhook). Aqui ficam só os passos do app, todos com o token de app:
 * 1. `whoami` (exige `kind: app` do app);
 * 2. o agente `<app>/assistente` (existente é reaproveitado, desativado é reativado);
 * 3. o canal global `<app>/global`, criado pela assinatura exata `inject`;
 * 4. o token `agent` `read+write+delete`, cifrado na integração (reemitido quando falta, foi revogado, expirou ou tem
 *    outros escopos; o anterior é revogado);
 * 5. o webhook `<URL pública>/api/engramind/webhook` com segredo novo (pulado se já está igual).
 */

export const APP_AGENT: EngramindAgentDescriptor = {
    identity: AGENT_IDENTITY,
    slug: AGENT_SLUG,
    name: async () => AGENT_NAME,
    description: AGENT_DESCRIPTION,
    secretKey: "agentToken",
    stateKey: "agentTokenId",
    scopes: AGENT_TOKEN_SCOPES,
    tokenLabel: `${ENGRAMIND_USER_AGENT} ${AGENT_IDENTITY}`,
}

const channelWord = (result: "created" | "restored" | "exists") => (result === "created" ? "criado" : result === "restored" ? "restaurado" : "existente")

async function ensureGlobalChannel(client: EngramindClient): Promise<BootstrapStepResult> {
    const global = await ensureAgentChannel(client, AGENT_SLUG, GLOBAL_CHANNEL, { name: GLOBAL_CHANNEL_NAME, description: GLOBAL_CHANNEL_DESCRIPTION })
    return { status: "ok", message: `Canal global ${channelWord(global)}` }
}

/** Passos da configuração automática do app, na ordem. */
export function engramindBootstrapSteps(): readonly BootstrapStepDef[] {
    return [
        appTokenStep(),
        agentStep("agent", AGENT_NAME, APP_AGENT),
        { id: "global-channel", label: "Canal global", run: ({ client }) => ensureGlobalChannel(client) },
        agentTokenStep("token", "Token do agente", APP_AGENT),
        webhookStep("Sem URL pública do app (nem NEXT_PUBLIC_APP_URL): sem os avisos de memória em tempo real."),
    ]
}

/** Estado da integração em `engramind_state` (trava, último resultado, id do token e o marcador do webhook). */
export const engramindStateStore: EngramindStateStore = {
    async read() {
        await dbConnect()
        return EngramindState.findById(ENGRAMIND_STATE_ID).lean() as ReturnType<EngramindStateStore["read"]>
    },
    async acquireLease(owner, until) {
        await dbConnect()
        await EngramindState.updateOne({ _id: ENGRAMIND_STATE_ID }, { $setOnInsert: { bootstrapLease: null } }, { upsert: true })
        const result = await EngramindState.updateOne(
            { _id: ENGRAMIND_STATE_ID, $or: [{ bootstrapLease: null }, { "bootstrapLease.until": { $lt: new Date() } }] },
            { $set: { bootstrapLease: { owner, until } } },
        )
        return result.matchedCount === 1
    },
    async renewLease(owner, until) {
        await EngramindState.updateOne({ _id: ENGRAMIND_STATE_ID, "bootstrapLease.owner": owner }, { $set: { "bootstrapLease.until": until } })
    },
    async releaseLease(owner) {
        await EngramindState.updateOne({ _id: ENGRAMIND_STATE_ID, "bootstrapLease.owner": owner }, { $set: { bootstrapLease: null } })
    },
    async saveBootstrap(value) {
        await EngramindState.updateOne({ _id: ENGRAMIND_STATE_ID }, { $set: { bootstrap: value } }, { upsert: true })
    },
    async tokenId(stateKey) {
        const state = await EngramindState.findById(ENGRAMIND_STATE_ID).select({ [stateKey]: 1 }).lean()
        return ((state as Record<string, unknown> | null)?.[stateKey] as string | null | undefined) ?? null
    },
    async swapTokenId(stateKey, previous, next) {
        const claimed = await EngramindState.updateOne({ _id: ENGRAMIND_STATE_ID, [stateKey]: previous }, { $set: { [stateKey]: next } })
        return claimed.matchedCount === 1
    },
    async setTokenId(stateKey, id) {
        await EngramindState.updateOne({ _id: ENGRAMIND_STATE_ID }, { $set: { [stateKey]: id } }, { upsert: true })
    },
    async setWebhookPending(pending) {
        await EngramindState.updateOne({ _id: ENGRAMIND_STATE_ID }, { $set: { webhookPending: pending } }, { upsert: true })
    },
}
