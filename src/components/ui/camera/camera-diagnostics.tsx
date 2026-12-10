"use client"

import { useEffect, useRef, useState, useSyncExternalStore } from "react"
import { cameraControls, minFocusDistanceOf } from "@/lib/camera"

/**
 * Painel de diagnóstico da câmera, escondido atrás de `?diagnostico=camera` (no leitor e na câmera da foto): o que o
 * navegador de fato entregou (câmera, resolução, foco, zoom, câmeras traseiras) e os números do app (zoom de abertura,
 * nitidez, tempo de leitura), atualizados a cada `CAMERA_DIAGNOSTICS_MS`. Serve para calibrar as constantes no aparelho
 * real; não mostra dado pessoal nem grava nada. Não recebe toques: os gestos continuam chegando à prévia.
 */

export const CAMERA_DIAGNOSTICS_PARAM = "diagnostico"
export const CAMERA_DIAGNOSTICS_VALUE = "camera"
/** Intervalo de atualização do painel (ms). */
export const CAMERA_DIAGNOSTICS_MS = 500
/** Posição: abaixo da barra do topo, compensando a área segura de cima e da esquerda. */
export const CAMERA_DIAGNOSTICS_CLASS =
    "pointer-events-none absolute left-[max(0.75rem,env(safe-area-inset-left))] top-[calc(max(0.75rem,env(safe-area-inset-top))+3.5rem)] z-10 max-w-[calc(100%-1.5rem)] whitespace-pre-wrap break-words rounded-md bg-black/70 p-2 font-mono text-[10px] leading-tight text-white"

const noSubscription = () => () => undefined
const enabledNow = () => new URLSearchParams(window.location.search).get(CAMERA_DIAGNOSTICS_PARAM) === CAMERA_DIAGNOSTICS_VALUE

/** O painel foi pedido na URL (`?diagnostico=camera`); `false` no servidor. */
export function useCameraDiagnostics(): boolean {
    return useSyncExternalStore(noSubscription, enabledNow, () => false)
}

const read = (get: (() => unknown) | undefined): Record<string, unknown> => {
    try {
        return (get?.() ?? {}) as Record<string, unknown>
    } catch {
        return {}
    }
}

const fixed = (value: unknown, digits = 2) => (typeof value === "number" && Number.isFinite(value) ? value.toFixed(digits) : "—")
const range = (value: unknown) => {
    const raw = value as { min?: unknown; max?: unknown; step?: unknown } | undefined
    return raw && typeof raw === "object" ? `${fixed(raw.min)}–${fixed(raw.max)}${raw.step !== undefined ? ` passo ${fixed(raw.step)}` : ""}` : "—"
}

/** Câmeras do `enumerateDevices` por orientação: traseiras identificadas e as de orientação desconhecida (frontais ficam de fora). */
export interface CameraList {
    back: string[]
    unknown: string[]
}

const cameraLines = ({ back, unknown }: CameraList) => [`traseiras (${back.length}): ${back.join(" | ") || "—"}`, ...(unknown.length > 0 ? [`orientação desconhecida (${unknown.length}): ${unknown.join(" | ")}`] : [])]

/** Linhas do painel a partir do track (puro, para teste). */
export function cameraDiagnosticsLines(track: MediaStreamTrack | null, cameras: CameraList, extra: Record<string, string>): string[] {
    if (!track) return ["Câmera desligada", ...Object.entries(extra).map(([key, value]) => `${key}: ${value}`), ...cameraLines(cameras)]
    const settings = read(track.getSettings?.bind(track))
    const capabilities = read(track.getCapabilities?.bind(track))
    const controls = cameraControls(track)
    const minFocus = minFocusDistanceOf(controls)
    return [
        `câmera: ${track.label || "—"}`,
        `resolução: ${fixed(settings.width, 0)}×${fixed(settings.height, 0)}`,
        `foco: ${typeof settings.focusMode === "string" ? settings.focusMode : "—"} (modos: ${controls.focusModes.join(", ") || "—"})`,
        `distância de foco (m): atual ${fixed(settings.focusDistance)} · faixa ${range(capabilities.focusDistance)}`,
        `foco mínimo usado: ${minFocus === null ? "—" : `${fixed(minFocus)} m`}`,
        `zoom do sensor: ${fixed(settings.zoom)} · faixa ${range(capabilities.zoom)}`,
        `pontos de foco: ${controls.pointsOfInterest ? "sim" : "não"}`,
        ...Object.entries(extra).map(([key, value]) => `${key}: ${value}`),
        ...cameraLines(cameras),
    ]
}

const BACK = /back|environment|traseira|rear/i
const FRONT = /front|user|frontal|selfie/i

/**
 * Separa as câmeras pelo rótulo: traseiras identificadas (`facing back`, `environment`…), frontais identificadas (fora da
 * lista) e as de orientação desconhecida (sem rótulo ou rótulo sem orientação), listadas à parte.
 */
export function classifyCameras(devices: Pick<MediaDeviceInfo, "kind" | "label" | "deviceId">[]): CameraList {
    const list: CameraList = { back: [], unknown: [] }
    for (const device of devices) {
        if (device.kind !== "videoinput") continue
        if (BACK.test(device.label)) list.back.push(device.label)
        else if (!FRONT.test(device.label)) list.unknown.push(device.label || device.deviceId.slice(0, 8) || "sem rótulo")
    }
    return list
}

async function listCameras(): Promise<CameraList> {
    try {
        return classifyCameras((await navigator.mediaDevices?.enumerateDevices?.()) ?? [])
    } catch {
        return { back: [], unknown: [] }
    }
}

interface CameraDiagnosticsProps {
    track: MediaStreamTrack | null
    /** Números do app, lidos a cada atualização (zoom de abertura, nitidez, tempo de leitura…). */
    extra?: () => Record<string, string>
}

export function CameraDiagnostics({ track, extra }: CameraDiagnosticsProps) {
    const [lines, setLines] = useState<string[]>([])
    const numbers = useRef(extra)
    useEffect(() => {
        numbers.current = extra
    }, [extra])
    useEffect(() => {
        let stopped = false
        let cameras: CameraList = { back: [], unknown: [] }
        const update = () => {
            if (!stopped) setLines(cameraDiagnosticsLines(track, cameras, numbers.current?.() ?? {}))
        }
        void listCameras().then((found) => {
            cameras = found
            update()
        })
        const timer = setInterval(update, CAMERA_DIAGNOSTICS_MS)
        return () => {
            stopped = true
            clearInterval(timer)
        }
    }, [track])
    return (
        <div className={CAMERA_DIAGNOSTICS_CLASS} data-testid="camera-diagnostics" aria-hidden>
            {lines.join("\n")}
        </div>
    )
}
