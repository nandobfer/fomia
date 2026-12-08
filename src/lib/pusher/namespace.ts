/**
 * Espaço de nomes dos canais do Pusher por instância do app. Módulo puro (cliente e servidor).
 *
 * Várias instâncias (este app, as prévias e outros apps) dividem o mesmo app do Soketi: sem
 * prefixo, o `private-app` e o `private-integration-{id}` de uma chegavam às telas da outra. Os nomes
 * lógicos (`appChannel()`, `integrationDebugChannel()`...) não mudam; só o transporte troca pelo nome
 * físico `private-<ns>.<resto>`: publicação (`publishToChannels`, `realtime` da central, logs de plugin),
 * assinatura (`acquireChannel`/`releaseChannel`) e autorização (`/api/pusher/auth`).
 */

const PRIVATE_PREFIX = "private-"

/**
 * Nome do banco no `MONGODB_URI` (o que separa as instâncias; as prévias usam o banco da produção). Aceita
 * `mongodb+srv`, vários hosts e credenciais. Sem banco no caminho, `test` (o padrão do driver); URI
 * ausente ou que não é do MongoDB, `null`.
 */
export function dbNameFromMongoUri(uri: string | undefined | null): string | null {
    const match = /^mongodb(?:\+srv)?:\/\/([^?#]*)/i.exec(uri?.trim() ?? "")
    if (!match) return null
    const withoutCredentials = match[1]!.slice(match[1]!.lastIndexOf("@") + 1)
    const slash = withoutCredentials.indexOf("/")
    const raw = slash === -1 ? "" : withoutCredentials.slice(slash + 1)
    let name = raw
    try {
        name = decodeURIComponent(raw)
    } catch {
        // nome com `%` solto: vale como está
    }
    return name.trim() || "test"
}

/** Nome físico do canal no espaço de nomes da instância (`ns` vazio: o próprio nome). */
export function namespacedChannel(channel: string, ns: string | undefined | null): string {
    if (!ns) return channel
    return channel.startsWith(PRIVATE_PREFIX) ? `${PRIVATE_PREFIX}${ns}.${channel.slice(PRIVATE_PREFIX.length)}` : `${ns}.${channel}`
}

/** Nome lógico de um canal físico desta instância; `null` quando o canal é de outra instância ou não tem o prefixo. */
export function stripChannelNamespace(channel: string, ns: string | undefined | null): string | null {
    if (!ns) return channel
    const privatePrefix = `${PRIVATE_PREFIX}${ns}.`
    if (channel.startsWith(privatePrefix)) {
        const rest = channel.slice(privatePrefix.length)
        return rest ? `${PRIVATE_PREFIX}${rest}` : null
    }
    const plainPrefix = `${ns}.`
    if (channel.startsWith(plainPrefix) && channel.length > plainPrefix.length) return channel.slice(plainPrefix.length)
    return null
}
