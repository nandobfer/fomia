"use client"

import { useEffect, useRef, useState, useSyncExternalStore, type RefObject } from "react"
import { createCodeDetector } from "../scanner/detector"

/** Por que a câmera não abriu (cada um tem a própria mensagem e oferece "Digitar código"). */
export type CameraError = "inseguro" | "permissao" | "sem-camera" | "falha"

export const CAMERA_ERROR_MESSAGES: Record<CameraError, string> = {
    inseguro: "A câmera só funciona em conexão segura (HTTPS).",
    permissao: "Permita o acesso à câmera para escanear.",
    "sem-camera": "Nenhuma câmera encontrada.",
    falha: "Não foi possível abrir a câmera.",
}

/** Erro do `getUserMedia` → motivo mostrado. */
export function cameraErrorOf(error: unknown): CameraError {
    const name = error instanceof Error || (typeof error === "object" && error !== null && "name" in error) ? String((error as { name: unknown }).name) : ""
    if (name === "NotAllowedError" || name === "SecurityError") return "permissao"
    if (name === "NotFoundError" || name === "OverconstrainedError") return "sem-camera"
    return "falha"
}

/** Ambiente sem câmera possível (sem HTTPS ou sem `getUserMedia`); `null` quando dá para tentar abrir. */
export function cameraSupportError(): CameraError | null {
    if (typeof window === "undefined") return null
    if (window.isSecureContext === false) return "inseguro"
    if (!navigator.mediaDevices?.getUserMedia) return "sem-camera"
    return null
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
}

/**
 * Câmera traseira (`facingMode: environment`, `ideal` para a webcam do desktop também servir) e o laço de leitura. Os
 * tracks param ao desmontar, com a aba ou o app em segundo plano (`visibilitychange`, `pagehide`) e com `active=false`,
 * e reabrem ao voltar: nenhuma câmera fica acesa escondida.
 */
export function useBarcodeScanner({ videoRef, active, onFrame }: BarcodeScannerOptions) {
    // Lido do navegador sem efeito (e `null` no servidor, para a hidratação bater).
    const unsupported = useSyncExternalStore(noSubscription, cameraSupportError, () => null)
    const [error, setError] = useState<CameraError | null>(null)
    const [running, setRunning] = useState(false)
    const [visible, setVisible] = useState(() => typeof document === "undefined" || document.visibilityState !== "hidden")
    const frame = useRef(onFrame)
    useEffect(() => {
        frame.current = onFrame
    }, [onFrame])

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
        }
        const stopIfHidden = () => { if (document.visibilityState === "hidden") stop() }
        document.addEventListener("visibilitychange", stopIfHidden)
        window.addEventListener("pagehide", stop)
        void (async () => {
            try {
                const opened = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: "environment" } }, audio: false })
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
                setRunning(true)
                const loop = async () => {
                    if (stopped) return
                    const current = videoRef.current
                    if (current && current.readyState >= 2 && document.visibilityState !== "hidden") {
                        try {
                            const found = await detector.detect(current)
                            if (!stopped) frame.current(found.map((row) => row.rawValue), Date.now())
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

    return { error: unsupported ?? error, running: running && active && visible && !unsupported }
}
