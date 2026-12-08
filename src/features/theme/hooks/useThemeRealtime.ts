"use client"

import { useEffect } from "react"
import { useRouter } from "next/navigation"
import { appChannel } from "@/lib/pusher/channel-names"
import { acquireChannel, isPusherClientAvailable, releaseChannel } from "@/lib/pusher/client"
import { THEME_UPDATED_EVENT } from "../constants"

/** Tema salvo em outra tela (cor ou arquivo de marca): relê o layout, que aplica a cor e os arquivos novos. */
export function useThemeRealtime() {
    const router = useRouter()
    useEffect(() => {
        if (!isPusherClientAvailable()) return
        const name = appChannel()
        const channel = acquireChannel(name)
        const refresh = () => router.refresh()
        channel.bind(THEME_UPDATED_EVENT, refresh)
        return () => {
            channel.unbind(THEME_UPDATED_EVENT, refresh)
            releaseChannel(name)
        }
    }, [router])
}
