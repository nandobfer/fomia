import { getFileObject } from "@nandobfer/integracoes/storage-s3/server"

/** Conteúdo inteiro de um arquivo do Storage (a v0.27.3 da lib só entrega o corpo como stream). */
export async function readStoredFile(key: string): Promise<Buffer> {
    const stored = await getFileObject(key)
    if (!stored.body) throw new Error("Arquivo vazio no Storage")
    return Buffer.from(await new Response(stored.body).arrayBuffer())
}
