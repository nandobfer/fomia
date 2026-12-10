"use client"

import { useEffect, useState, type RefObject } from "react"
import { cameraErrorOf, openCameraStream, type CameraError } from "@/lib/camera"

/** Erro da câmera ou da prévia (`reproducao`: o stream abriu, mas o vídeo não reproduz). */
export type CaptureError = CameraError | "reproducao"

/**
 * Stream da câmera traseira na prévia: para os tracks ao desmontar, com `active=false` e com a aba oculta (e reabre ao
 * voltar). Devolve o track de vídeo ativo, para o foco e o zoom.
 */
export function useCameraStream(videoRef: RefObject<HTMLVideoElement | null>, active: boolean) {
    const [error, setError] = useState<CaptureError | null>(null)
    const [running, setRunning] = useState(false)
    const [track, setTrack] = useState<MediaStreamTrack | null>(null)
    const [attempt, setAttempt] = useState(0)
    const [visible, setVisible] = useState(() => typeof document === "undefined" || document.visibilityState !== "hidden")

    useEffect(() => {
        const update = () => setVisible(document.visibilityState !== "hidden")
        const hide = () => setVisible(false)
        document.addEventListener("visibilitychange", update)
        window.addEventListener("pagehide", hide)
        window.addEventListener("pageshow", update)
        return () => {
            document.removeEventListener("visibilitychange", update)
            window.removeEventListener("pagehide", hide)
            window.removeEventListener("pageshow", update)
        }
    }, [])

    useEffect(() => {
        if (!active || !visible) return
        let stopped = false
        let stream: MediaStream | null = null
        const video = videoRef.current
        // Só com um quadro na prévia o disparo fica habilitado.
        const markReady = () => {
            if (stopped) return
            setError(null)
            setRunning(true)
        }
        const release = () => {
            stream?.getTracks().forEach((current) => current.stop())
            if (video && stream && video.srcObject === stream) video.srcObject = null
        }
        void (async () => {
            try {
                const opened = await openCameraStream(() => !stopped)
                // Resposta atrasada (diálogo fechado, aba oculta): descarta sem exibir.
                if (stopped) {
                    opened.getTracks().forEach((current) => current.stop())
                    return
                }
                stream = opened
                if (!video) return
                video.srcObject = opened
                try {
                    await video.play()
                } catch {
                    // WebView que entrega o stream mas não reproduz inline: tela preta sem foto possível.
                    if (stopped) return
                    release()
                    setError("reproducao")
                    return
                }
                if (stopped) return
                setTrack(opened.getVideoTracks()[0] ?? opened.getTracks()[0] ?? null)
                if (video.readyState >= 2) markReady()
                else video.addEventListener("loadeddata", markReady, { once: true })
            } catch (failure) {
                if (!stopped) setError(cameraErrorOf(failure))
            }
        })()
        return () => {
            stopped = true
            video?.removeEventListener("loadeddata", markReady)
            release()
            setRunning(false)
            setTrack(null)
        }
    }, [active, visible, attempt, videoRef])

    const retry = () => {
        setError(null)
        setAttempt((current) => current + 1)
    }

    return { error, running: running && active && visible, track, retry }
}
