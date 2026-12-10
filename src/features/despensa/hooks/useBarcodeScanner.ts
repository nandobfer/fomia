"use client"

import { useEffect, useRef, useState, useSyncExternalStore, type RefObject } from "react"
import { cameraErrorOf, cameraSupportError, openCameraStream, type CameraError } from "@/lib/camera"
import { frameRectContainsCenter, type FrameRect } from "@/lib/camera-frame"
import { createCodeDetector } from "../scanner/detector"

export { cameraErrorOf, cameraSupportError, type CameraError }

export const CAMERA_ERROR_MESSAGES: Record<CameraError, string> = {
    inseguro: "A câmera só funciona em conexão segura (HTTPS).",
    permissao: "Permita o acesso à câmera para escanear.",
    "sem-camera": "Nenhuma câmera encontrada.",
    falha: "Não foi possível abrir a câmera.",
}

const noSubscription = () => () => undefined

/** Folga entre o fim de uma leitura e a próxima (ms). */
export const SCAN_INTERVAL_MS = 200

interface BarcodeScannerOptions {
    videoRef: RefObject<HTMLVideoElement | null>
    /** `false` com um painel aberto: os tracks são parados e a câmera reabre ao voltar a `true`. */
    active: boolean
    /** Códigos lidos neste quadro (vazio quando nada foi lido), com o instante. */
    onFrame: (codes: string[], now: number) => void
    /**
     * Parte do quadro visível na prévia (cover e zoom digital), lida a cada quadro: código com o centro fora dela não
     * conta, para nunca abrir o produto de um código que a pessoa não vê. Sem região (ou sem a posição do código), vale.
     */
    visibleRegion?: () => FrameRect | null
}

/**
 * Câmera traseira pela mesma abertura da foto (`openCameraStream`: `exact` e, só sem a lente, `ideal`, para a webcam do
 * desktop também servir), em 1080p e com o acesso ao zoom do sensor, e o laço de leitura. Devolve o track ativo, para o
 * foco e o zoom. Os tracks param ao desmontar, com a aba ou o app em segundo plano (`visibilitychange`, `pagehide`) e com
 * `active=false`, e reabrem ao voltar: nenhuma câmera fica acesa escondida.
 */
export function useBarcodeScanner({ videoRef, active, onFrame, visibleRegion }: BarcodeScannerOptions) {
    // Lido do navegador sem efeito (e `null` no servidor, para a hidratação bater).
    const unsupported = useSyncExternalStore(noSubscription, cameraSupportError, () => null)
    const [error, setError] = useState<CameraError | null>(null)
    const [running, setRunning] = useState(false)
    const [track, setTrack] = useState<MediaStreamTrack | null>(null)
    const [visible, setVisible] = useState(() => typeof document === "undefined" || document.visibilityState !== "hidden")
    const frame = useRef(onFrame)
    const region = useRef(visibleRegion)
    useEffect(() => {
        frame.current = onFrame
        region.current = visibleRegion
    }, [onFrame, visibleRegion])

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
        if (!active || !visible || cameraSupportError()) return
        let stopped = false
        let stream: MediaStream | null = null
        let timer: ReturnType<typeof setTimeout> | null = null
        const stop = () => {
            if (stopped) return
            stopped = true
            if (timer) clearTimeout(timer)
            stream?.getTracks().forEach((track) => track.stop())
            const video = videoRef.current
            if (video && video.srcObject === stream) video.srcObject = null
            setRunning(false)
            setTrack(null)
        }
        const stopIfHidden = () => { if (document.visibilityState === "hidden") stop() }
        document.addEventListener("visibilitychange", stopIfHidden)
        window.addEventListener("pagehide", stop)
        void (async () => {
            try {
                const opened = await openCameraStream(() => !stopped, { resolution: "scanner" })
                if (stopped) {
                    opened.getTracks().forEach((track) => track.stop())
                    return
                }
                stream = opened
                const video = videoRef.current
                if (video) {
                    video.srcObject = opened
                    await video.play()
                }
                if (stopped) return
                const detector = await createCodeDetector()
                if (stopped) return
                setError(null)
                setTrack(opened.getVideoTracks()[0] ?? opened.getTracks()[0] ?? null)
                setRunning(true)
                const loop = async () => {
                    if (stopped) return
                    const current = videoRef.current
                    if (current && current.readyState >= 2 && document.visibilityState !== "hidden") {
                        try {
                            const found = await detector.detect(current)
                            const shown = region.current?.() ?? null
                            const inView = shown ? found.filter((row) => !row.boundingBox || frameRectContainsCenter(shown, row.boundingBox)) : found
                            if (!stopped) frame.current(inView.map((row) => row.rawValue), Date.now())
                        } catch {
                            // Quadro ilegível (ex.: vídeo trocando de tamanho): tenta no próximo.
                        }
                    }
                    if (!stopped) timer = setTimeout(() => void loop(), SCAN_INTERVAL_MS)
                }
                void loop()
            } catch (failure) {
                if (!stopped) setError(cameraErrorOf(failure))
                stop()
            }
        })()
        return () => {
            document.removeEventListener("visibilitychange", stopIfHidden)
            window.removeEventListener("pagehide", stop)
            stop()
        }
    }, [active, visible, videoRef])

    const live = running && active && visible && !unsupported
    return { error: unsupported ?? error, running: live, track: live ? track : null }
}
