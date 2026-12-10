"use client"

import { useEffect, useState, type RefObject } from "react"
import { visibleFrameRect, type FrameRect } from "@/lib/camera-frame"
import { smoothRect, type Observation } from "@/lib/camera-vision/framing"
import type { NormRect } from "@/lib/camera-vision/region"
import type { CameraVisionModelId } from "@/lib/camera-vision/models"

/** Menor intervalo entre dois quadros enviados ao modelo (~15 por segundo no máximo). */
export const VISION_MIN_INTERVAL_MS = 66
/** Lado maior do quadro reduzido enviado ao modelo. */
export const VISION_INPUT_SIZE = 320
/** Falhas seguidas na inferência até desistir do reconhecimento nesta abertura. */
export const VISION_MAX_FAILURES = 3

export type VisionStatus = "desligado" | "carregando" | "pronto" | "indisponivel"

export interface VisionFrame {
    observation: Observation
    /** `performance.now()` do quadro analisado. */
    at: number
    /** Área visível do quadro naquele instante (pixels nativos): a base do recorte. */
    visible: FrameRect
    /** Retângulo suavizado entre quadros, para o destaque não tremer; `null` sem objeto. */
    highlight: NormRect | null
}

interface Options {
    videoRef: RefObject<HTMLVideoElement | null>
    previewRef: RefObject<HTMLElement | null>
    /** Modelo escolhido; `null` = reconhecimento desligado. */
    model: CameraVisionModelId | null
    /** Câmera mostrando quadros. */
    active: boolean
    /** Captura ou pinça em andamento: nenhum quadro novo (o último continua valendo). */
    paused: boolean
    withQuad: boolean
    digitalZoom: number
}

type Engine = Awaited<ReturnType<typeof import("@/lib/camera-vision/engine").loadVisionEngine>>

/**
 * Reconhecimento ao vivo: carrega o motor só ao abrir (por `import()`) e manda à inferência uma cópia reduzida da área
 * visível, um quadro por vez e no máximo a cada `VISION_MIN_INTERVAL_MS` (quadros que chegam com outro em análise são
 * descartados, nunca enfileirados). Para com a aba oculta, sem câmera, na captura e na pinça. Sem suporte, falha na
 * carga ou falhas seguidas, fica `indisponivel` em silêncio: a câmera segue sem reconhecimento.
 */
export function useCameraVision({ videoRef, previewRef, model, active, paused, withQuad, digitalZoom }: Options) {
    const [engine, setEngine] = useState<{ model: CameraVisionModelId; engine: Engine | null } | null>(null)
    const [failed, setFailed] = useState<CameraVisionModelId | null>(null)
    const [frame, setFrame] = useState<VisionFrame | null>(null)

    useEffect(() => {
        if (!model) return
        let stopped = false
        void import("@/lib/camera-vision/engine")
            .then(({ loadVisionEngine }) => loadVisionEngine(model))
            .then((loaded) => !stopped && setEngine({ model, engine: loaded }))
            .catch(() => !stopped && setFailed(model))
        return () => {
            stopped = true
        }
    }, [model])

    const loaded = model && engine?.model === model ? engine.engine : null
    const status: VisionStatus = !model ? "desligado" : failed === model ? "indisponivel" : loaded ? "pronto" : "carregando"
    // Indisponível (inclusive depois de falhas seguidas na análise): nenhum quadro novo.
    const ready = status === "pronto" ? loaded : null

    useEffect(() => {
        const video = videoRef.current
        if (!ready || !active || paused || !video || !model) return
        let stopped = false
        let busy = false
        let last = -Infinity
        let failures = 0
        let handle = 0
        const useVideoCallback = typeof video.requestVideoFrameCallback === "function"

        const analyze = async (now: number) => {
            const view = previewRef.current?.getBoundingClientRect()
            const visible = visibleFrameRect({ videoWidth: video.videoWidth, videoHeight: video.videoHeight, viewWidth: view?.width ?? 0, viewHeight: view?.height ?? 0, digitalZoom })
            if (!visible) return
            const scale = VISION_INPUT_SIZE / Math.max(visible.width, visible.height)
            const bitmap = await createImageBitmap(video, Math.round(visible.x), Math.round(visible.y), Math.round(visible.width), Math.round(visible.height), {
                resizeWidth: Math.max(1, Math.round(visible.width * scale)),
                resizeHeight: Math.max(1, Math.round(visible.height * scale)),
                resizeQuality: "low",
            })
            if (stopped) {
                bitmap.close()
                return
            }
            const result = await ready.analyze(bitmap, withQuad)
            // `null`: o motor ainda analisava outro quadro (ex.: de uma abertura já fechada); este foi descartado.
            if (!result) return
            failures = 0
            if (stopped) return
            const { observation } = result
            const rect = observation.region?.rect ?? null
            setFrame((previous) => ({ observation, at: now, visible, highlight: rect && smoothRect(previous?.highlight ?? null, rect) }))
        }

        const tick = () => {
            if (stopped) return
            const now = performance.now()
            if (!busy && now - last >= VISION_MIN_INTERVAL_MS && video.readyState >= 2 && document.visibilityState !== "hidden") {
                busy = true
                last = now
                analyze(now)
                    .catch(() => {
                        failures++
                        if (failures >= VISION_MAX_FAILURES && !stopped) setFailed(model)
                    })
                    .finally(() => {
                        busy = false
                    })
            }
            schedule()
        }
        const schedule = () => {
            if (stopped) return
            handle = useVideoCallback ? video.requestVideoFrameCallback(tick) : requestAnimationFrame(tick)
        }
        schedule()
        return () => {
            stopped = true
            if (useVideoCallback) video.cancelVideoFrameCallback(handle)
            else cancelAnimationFrame(handle)
        }
    }, [ready, active, paused, withQuad, digitalZoom, model, videoRef, previewRef])

    return { status, frame: status === "pronto" ? frame : null }
}
