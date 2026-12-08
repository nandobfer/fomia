import { EngramindError, engramindCodeOf } from "@engramind/client/server"
import { engramindClientFor, engramindConnection, messageOf, publishEngramind } from "@nandobfer/integracoes/engramind/server"
import { dbConnect } from "@/lib/db"
import { loggerFor } from "@/lib/logger"
import { ENGRAMIND_STATE_ID, EngramindState, PendingWrite, type IPendingWrite, type PendingOp } from "./models"

/**
 * Fila temporária das gravações de memória que o Engramind não aceitou por estar fora do ar (ou sem token) —
 * `engramind_pending_writes`. NÃO é fonte: nada lê esta fila para o prompt nem para as telas; a entrada é apagada assim
 * que chega. Uma entrada por canal + alvo (criação: a `key` da memória; edição/arquivamento: o id) — a gravação mais
 * nova substitui a pendente. Entregue pela rotina `engramind-entregar-pendencias` (a cada minuto) e pelo
 * "Entregar agora" da integração.
 */

const log = () => loggerFor({ module: "engramind" })

const UNAVAILABLE_CODES = new Set(["UNREACHABLE", "PROXY_MASKED", "NOT_CONFIGURED", "AUTH_INVALID", "RATE_LIMITED", "TOKEN_REVOKED", "TOKEN_EXPIRED"])

/** Indisponibilidade (rede, configuração, token, 5xx, 429): adianta repetir. Recusa do conteúdo: não adianta. */
export function isEngramindUnavailable(error: unknown): boolean {
    if (!(error instanceof EngramindError)) return error instanceof Error && (error.name === "AbortError" || error.name === "TimeoutError" || error.message === "fetch failed")
    const code = engramindCodeOf(error)
    if (code && UNAVAILABLE_CODES.has(code)) return true
    return error.status >= 500 || error.status === 429
}

export const pendingWriteId = (channel: string, target: string) => `${channel}:${target}`

export interface EnqueueInput {
    channel: string
    op: PendingOp
    target: string
    body?: Record<string, unknown>
}

/** Enfileira (a mais nova substitui a pendente do mesmo canal + alvo). Log `warn`, sem o texto. */
export async function enqueuePendingWrite(input: EnqueueInput, error: unknown): Promise<void> {
    await dbConnect()
    await PendingWrite.updateOne(
        { _id: pendingWriteId(input.channel, input.target) },
        {
            $set: { channel: input.channel, op: input.op, target: input.target, body: input.body ?? {}, lastError: messageOf(error).slice(0, 500), failed: false },
            $setOnInsert: { attempts: 0 },
        },
        { upsert: true },
    )
    log().warn({ channel: input.channel, op: input.op, target: input.target, err: messageOf(error) }, "[engramind] gravação da memória foi para a fila de pendências")
    await publishEngramind({ type: "pending.updated" })
}

/** Cliente com o token do agente principal; `null` sem configuração ou sem token (rode a configuração automática). */
export async function agentClient() {
    const connection = await engramindConnection()
    const token = connection?.agentTokens.agentToken
    return connection && token ? engramindClientFor(connection.baseUrl, token) : null
}

type AgentClient = NonNullable<Awaited<ReturnType<typeof agentClient>>>

async function deliver(entry: IPendingWrite, client: AgentClient): Promise<void> {
    if (entry.op === "upsert") {
        await client.call("POST", "/v1/memories", { body: { ...entry.body, channel: entry.channel, key: entry.target, upsert: true } })
        return
    }
    if (entry.op === "update") {
        await client.call("PATCH", `/v1/memories/${encodeURIComponent(entry.target)}`, { body: entry.body })
        return
    }
    await client.call("POST", `/v1/memories/${encodeURIComponent(entry.target)}/archive`)
}

/** Erros de rede seguidos antes de interromper o lote (o Engramind continua fora). */
const UNAVAILABLE_BEFORE_STOP = 3
const BATCH = 200

export interface FlushResult {
    delivered: number
    failed: number
    remaining: number
}

/** Entrega as pendências (rotina e "Entregar agora"). Nunca lança por item; para quando o Engramind segue fora. */
export async function flushPendingWrites(): Promise<FlushResult> {
    await dbConnect()
    const entries = await PendingWrite.find({ failed: false }).sort({ createdAt: 1 }).limit(BATCH).lean<IPendingWrite[]>()
    let delivered = 0
    let failed = 0
    if (entries.length) {
        let client: AgentClient | null = null
        try {
            client = await agentClient()
        } catch (error) {
            log().warn({ err: messageOf(error), pending: entries.length }, "[engramind] pendências não entregues: Engramind indisponível")
        }
        let unavailable = 0
        for (const entry of client ? entries : []) {
            try {
                await deliver(entry, client!)
                await PendingWrite.deleteOne({ _id: entry._id, updatedAt: entry.updatedAt })
                delivered++
                unavailable = 0
            } catch (error) {
                // A memória editada/arquivada deixou de existir: nada a entregar.
                if (entry.op !== "upsert" && engramindCodeOf(error) === "MEMORY_NOT_FOUND") {
                    await PendingWrite.deleteOne({ _id: entry._id, updatedAt: entry.updatedAt })
                    continue
                }
                const giveUp = !isEngramindUnavailable(error)
                await PendingWrite.updateOne({ _id: entry._id, updatedAt: entry.updatedAt }, { $set: { lastError: messageOf(error).slice(0, 500), failed: giveUp }, $inc: { attempts: 1 } })
                if (giveUp) {
                    failed++
                    log().warn({ channel: entry.channel, op: entry.op, err: messageOf(error) }, "[engramind] pendência recusada pelo Engramind")
                    continue
                }
                if (++unavailable >= UNAVAILABLE_BEFORE_STOP) break
            }
        }
    }
    const remaining = await PendingWrite.countDocuments({})
    const result = { delivered, failed, remaining }
    await EngramindState.updateOne({ _id: ENGRAMIND_STATE_ID }, { $set: { pendingWrites: { lastRunAt: new Date(), lastResult: result } } }, { upsert: true }).catch(() => undefined)
    if (delivered || failed) await publishEngramind({ type: "pending.updated" })
    return result
}

export async function pendingWritesSummary() {
    await dbConnect()
    const [total, failures] = await Promise.all([
        PendingWrite.countDocuments({}),
        PendingWrite.find({ $or: [{ failed: true }, { attempts: { $gt: 0 } }] }).sort({ updatedAt: -1 }).limit(20).lean<IPendingWrite[]>(),
    ])
    return { total, failures: failures.map((item) => ({ id: item._id, channel: item.channel, op: item.op, error: item.lastError, failed: item.failed, attempts: item.attempts })) }
}

export async function discardPendingWrite(id: string): Promise<boolean> {
    await dbConnect()
    return (await PendingWrite.deleteOne({ _id: id })).deletedCount === 1
}
