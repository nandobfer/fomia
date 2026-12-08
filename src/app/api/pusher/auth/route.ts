import { NextResponse, type NextRequest } from "next/server"
import { getPusherServer } from "@/lib/pusher/server"
import { isChannelAuthorized } from "@/lib/pusher/channel-auth"
import { getAuthContext } from "@/lib/auth/context"
import { logger } from "@/lib/logger"
import { stripChannelNamespace } from "@/lib/pusher/namespace"
import { serverChannelNamespace } from "@/lib/pusher/server-namespace"
import { isTermsAcceptancePending } from "@/features/legal/server/current"

export const runtime = "nodejs"

/**
 * POST /api/pusher/auth — autoriza assinaturas de canais privados. O Pusher envia `socket_id` e `channel_name` como
 * `application/x-www-form-urlencoded`. Regras em `src/lib/pusher/channel-auth.ts`, sobre o nome lógico: o cliente
 * assina o nome físico no espaço de nomes desta instância, e canal de outra instância (ou sem o prefixo) recebe 403.
 * Com o aceite dos termos pendente, nada é autorizado.
 */
export async function POST(request: NextRequest) {
    const params = new URLSearchParams(await request.text())
    const socketId = params.get("socket_id")
    const channel = params.get("channel_name")
    if (!socketId || !channel) return NextResponse.json({ error: "Parâmetros inválidos" }, { status: 400 })

    let pusher: Awaited<ReturnType<typeof getPusherServer>>
    try {
        pusher = await getPusherServer()
    } catch {
        return NextResponse.json({ error: "Pusher não configurado" }, { status: 503 })
    }

    try {
        const auth = await getAuthContext()
        if (auth && (await isTermsAcceptancePending(auth.user.aceiteTermosVersao))) return NextResponse.json({ error: "Aceite os termos para continuar" }, { status: 403 })
        const logical = stripChannelNamespace(channel, serverChannelNamespace())
        if (logical === null || !(await isChannelAuthorized(logical, auth))) return NextResponse.json({ error: "Acesso negado" }, { status: 403 })
        return NextResponse.json(pusher.authorizeChannel(socketId, channel))
    } catch (error) {
        logger.error({ err: error, channel }, "[pusher] Erro ao autorizar canal")
        return NextResponse.json({ error: "Erro ao verificar acesso" }, { status: 500 })
    }
}
