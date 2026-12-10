"use client"

import { useCallback, useEffect, useRef, useState, type RefObject } from "react"
import { FOCUS_HOLD_MS, FOCUS_RESTART_MS } from "@/lib/camera"
import { viewPointToFrame } from "@/lib/camera-frame"
import { SCANNER_BLUR_SCORE, SHARPNESS_SAMPLE_WIDTH, focusScore } from "@/lib/camera-sharpness"

/** Intervalo entre duas medidas de nitidez (ms). */
export const SHARPNESS_SAMPLE_MS = 300
/** Borrada por esse tempo: a instrução vira "Muito perto" (ms). */
export const SCANNER_BLUR_HINT_MS = 1500
/** Borrada e sem leitura por esse tempo: o leitor reinicia a busca de foco sozinho (ms). */
export const SCANNER_REFOCUS_MS = 2000
/** Intervalo mínimo entre dois refocos automáticos (ms). */
export const SCANNER_REFOCUS_GAP_MS = 3000
/**
 * Janela do foco por toque (ms): o reinício da busca (`FOCUS_RESTART_MS`) mais o tempo no ponto tocado
 * (`FOCUS_HOLD_MS`, que só começa depois do reinício). O automático não dispara antes de ela acabar.
 */
export const TAP_FOCUS_WINDOW_MS = FOCUS_RESTART_MS + FOCUS_HOLD_MS

interface ScannerSharpnessOptions {
    videoRef: RefObject<HTMLVideoElement | null>
    previewRef: RefObject<HTMLElement | null>
    /** A mira: só o recorte dela é medido. Sem ela, vale a parte visível do quadro. */
    aimRef: RefObject<HTMLElement | null>
    /** Zoom digital da prévia, lido a cada medida. */
    digitalZoom: RefObject<number>
    running: boolean
    /** Quadros com algum código: cada leitura zera a contagem. */
    reads: number
    /** Pinça em andamento: o refoco espera. */
    pinching: () => boolean
    onRefocus: () => void
}

/** Recorte da mira no quadro (px), pela mesma geometria da prévia (cover e zoom digital). */
function aimCrop(video: HTMLVideoElement, preview: HTMLElement | null, aim: HTMLElement | null, digitalZoom: number) {
    const full = { x: 0, y: 0, width: video.videoWidth, height: video.videoHeight }
    const view = preview?.getBoundingClientRect()
    const box = aim?.getBoundingClientRect()
    if (!view || !box || !(view.width > 0) || !(box.width > 0) || !(box.height > 0)) return full
    const geometry = { videoWidth: video.videoWidth, videoHeight: video.videoHeight, viewWidth: view.width, viewHeight: view.height, digitalZoom }
    const start = viewPointToFrame({ x: box.left - view.left, y: box.top - view.top }, geometry)
    const end = viewPointToFrame({ x: box.right - view.left, y: box.bottom - view.top }, geometry)
    if (!start || !end || end.x <= start.x || end.y <= start.y) return full
    return { x: start.x * video.videoWidth, y: start.y * video.videoHeight, width: (end.x - start.x) * video.videoWidth, height: (end.y - start.y) * video.videoHeight }
}

/**
 * Nitidez do recorte da mira, medida a cada `SHARPNESS_SAMPLE_MS` enquanto o leitor está ligado (`focusScore` sobre o
 * recorte reduzido a `SHARPNESS_SAMPLE_WIDTH` px). Abaixo de `SCANNER_BLUR_SCORE` por `SCANNER_BLUR_HINT_MS`, `blurry`
 * liga ("Muito perto"); por `SCANNER_REFOCUS_MS` sem leitura e fora da pinça, chama `onRefocus` (no máximo um a cada
 * `SCANNER_REFOCUS_GAP_MS`). Uma leitura zera a contagem. O foco por toque tem prioridade: `manualFocus` (chamado no
 * toque) zera a contagem e bloqueia o automático até o fim da janela do toque (`TAP_FOCUS_WINDOW_MS`), então ele não
 * cancela o ponto escolhido nem a volta ao centro dele. Sem canvas utilizável, a nota é `null` e nada dispara. `score` guarda a última nota, para o painel.
 */
export function useScannerSharpness({ videoRef, previewRef, aimRef, digitalZoom, running, reads, pinching, onRefocus }: ScannerSharpnessOptions) {
    const [blurry, setBlurry] = useState(false)
    const score = useRef<number | null>(null)
    /** Início do borrão atual e o último refoco (automático ou por toque). */
    const marks = useRef<{ lowSince: number | null; lastRefocus: number; blockedUntil: number }>({ lowSince: null, lastRefocus: Number.NEGATIVE_INFINITY, blockedUntil: Number.NEGATIVE_INFINITY })
    const latest = useRef({ reads, pinching, onRefocus })
    useEffect(() => {
        latest.current = { reads, pinching, onRefocus }
    }, [reads, pinching, onRefocus])

    useEffect(() => {
        if (!running) return
        let canvas: HTMLCanvasElement | null = null
        let context: CanvasRenderingContext2D | null = null
        const mark = { lowSince: null as number | null, lastRefocus: Number.NEGATIVE_INFINITY, blockedUntil: Number.NEGATIVE_INFINITY }
        marks.current = mark
        let seenReads = latest.current.reads
        let timer: ReturnType<typeof setTimeout> | null = null

        const measure = (): number | null => {
            const video = videoRef.current
            if (!video || video.readyState < 2 || !(video.videoWidth > 0) || !(video.videoHeight > 0)) return null
            try {
                canvas ??= document.createElement("canvas")
                context ??= canvas.getContext("2d", { willReadFrequently: true })
                if (!context) return null
                const crop = aimCrop(video, previewRef.current, aimRef.current, digitalZoom.current ?? 1)
                const width = SHARPNESS_SAMPLE_WIDTH
                const height = Math.max(3, Math.round((width * crop.height) / crop.width))
                canvas.width = width
                canvas.height = height
                context.drawImage(video, crop.x, crop.y, crop.width, crop.height, 0, 0, width, height)
                return focusScore(context.getImageData(0, 0, width, height))
            } catch {
                return null
            }
        }

        const tick = () => {
            const value = measure()
            score.current = value
            const now = Date.now()
            if (latest.current.reads !== seenReads) {
                seenReads = latest.current.reads
                mark.lowSince = null
            }
            if (value === null || value >= SCANNER_BLUR_SCORE) {
                mark.lowSince = null
                setBlurry(false)
            } else {
                mark.lowSince ??= now
                const low = now - mark.lowSince
                setBlurry(low >= SCANNER_BLUR_HINT_MS)
                if (low >= SCANNER_REFOCUS_MS && now - mark.lastRefocus >= SCANNER_REFOCUS_GAP_MS && now >= mark.blockedUntil && !latest.current.pinching()) {
                    mark.lastRefocus = now
                    latest.current.onRefocus()
                }
            }
            timer = setTimeout(tick, SHARPNESS_SAMPLE_MS)
        }
        timer = setTimeout(tick, SHARPNESS_SAMPLE_MS)
        return () => {
            if (timer) clearTimeout(timer)
            score.current = null
            setBlurry(false)
        }
    }, [running, videoRef, previewRef, aimRef, digitalZoom])

    const manualFocus = useCallback(() => {
        const now = Date.now()
        marks.current.lowSince = null
        marks.current.lastRefocus = now
        marks.current.blockedUntil = now + TAP_FOCUS_WINDOW_MS
    }, [])

    return { blurry: running && blurry, score, manualFocus }
}
