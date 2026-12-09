import { NextResponse } from "next/server"
import { getFileObject } from "@nandobfer/integracoes/storage-s3/server"

/** Resposta com a foto do Storage (privada da dona: sem cache compartilhado). */
export async function photoResponse(photo: { key: string; mediaType: string }): Promise<Response> {
    const file = await getFileObject(photo.key)
    return new NextResponse(file.body as BodyInit, {
        headers: {
            "Content-Type": photo.mediaType,
            "Cache-Control": "private, max-age=3600",
            "X-Content-Type-Options": "nosniff",
            ...(file.contentLength ? { "Content-Length": String(file.contentLength) } : {}),
        },
    })
}
