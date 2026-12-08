import { createHash } from "node:crypto"
import { dbNameFromMongoUri, namespacedChannel } from "./namespace"

/**
 * Espaço de nomes dos canais desta instância, só no servidor: os 10 primeiros caracteres hex do
 * SHA-256 do nome do banco, para não expor o nome no navegador. Sem `MONGODB_URI` válido, vazio (sem prefixo).
 */
export function channelNamespaceFromMongoUri(uri: string | undefined | null): string {
    const dbName = dbNameFromMongoUri(uri)
    return dbName ? createHash("sha256").update(dbName).digest("hex").slice(0, 10) : ""
}

let cached: { uri: string | undefined; ns: string } | null = null

/** Espaço de nomes desta instância, lido do `MONGODB_URI` (guardado enquanto a variável não muda). */
export function serverChannelNamespace(): string {
    const uri = process.env.MONGODB_URI
    if (!cached || cached.uri !== uri) cached = { uri, ns: channelNamespaceFromMongoUri(uri) }
    return cached.ns
}

/** Nome físico de um canal desta instância (publicação no servidor). */
export function serverChannel(channel: string): string {
    return namespacedChannel(channel, serverChannelNamespace())
}
