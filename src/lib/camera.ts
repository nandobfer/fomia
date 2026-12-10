/**
 * Câmera do navegador (`getUserMedia`), compartilhada pelo escaneador e pela captura de fotos. O `capture` do
 * `<input type="file">` não escolhe a lente no Android (o Chrome só repassa sim/não ao app de câmera, que costuma
 * reabrir na última lente usada): quem precisa garantir a traseira abre a câmera por aqui.
 */

/** Por que a câmera não abriu. */
export type CameraError = "inseguro" | "permissao" | "sem-camera" | "falha"

/** Erro do `getUserMedia` → motivo. */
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

/**
 * Constraints da foto: a câmera traseira (`exact` na primeira tentativa, `ideal` na reserva) e a maior resolução que o
 * aparelho suportar até 4K, para a nota fiscal ficar legível.
 */
export function photoConstraints(lens: "exact" | "ideal" = "exact"): MediaStreamConstraints {
    return { video: { facingMode: { [lens]: "environment" }, width: { ideal: 3840 }, height: { ideal: 2160 } }, audio: false }
}

/** Erros de "essa lente não existe aqui": só eles relaxam a lente (permissão negada não tenta de novo). */
const LENS_UNAVAILABLE = new Set(["OverconstrainedError", "NotFoundError"])

/**
 * Abre a câmera traseira da foto. Primeiro exige a lente (`exact`): com `ideal`, o navegador pesa a lente junto com a
 * resolução e pode entregar a frontal quando ela chega mais perto de 4K. Sem traseira (webcam do desktop, aparelho de
 * uma câmera só, navegador sem `facingMode`), relaxa para `ideal` e recebe a câmera que houver.
 * `stillWanted` é consultado logo antes da segunda tentativa: se quem pediu já desistiu (fechou), não chama o
 * `getUserMedia` de novo (nem pedido de permissão, nem câmera acesa) e rejeita com `AbortError`.
 */
export async function openCameraStream(stillWanted: () => boolean = () => true): Promise<MediaStream> {
    try {
        return await navigator.mediaDevices.getUserMedia(photoConstraints("exact"))
    } catch (error) {
        const name = typeof error === "object" && error !== null && "name" in error ? String((error as { name: unknown }).name) : ""
        if (!LENS_UNAVAILABLE.has(name)) throw error
        if (!stillWanted()) throw new DOMException("A abertura da câmera foi cancelada.", "AbortError")
        return navigator.mediaDevices.getUserMedia(photoConstraints("ideal"))
    }
}

/** Faixa de zoom do sensor (`getCapabilities().zoom`). */
export interface ZoomRange {
    min: number
    max: number
    step: number
}

/** Controles que o track aceita: zoom do sensor, modos de foco e foco por ponto (`pointsOfInterest`). */
export interface CameraControls {
    zoom: ZoomRange | null
    focusModes: string[]
    pointsOfInterest: boolean
}

/** Ponto do quadro em coordenadas normalizadas (0–1), como o `pointsOfInterest` espera. */
export interface FramePoint {
    x: number
    y: number
}

/** Constraints da Image Capture que o `lib.dom` ainda não tipa. */
type CameraConstraintSet = MediaTrackConstraintSet & { zoom?: number; focusMode?: string; pointsOfInterest?: FramePoint[] }

/** Quanto tempo o foco fica no ponto tocado antes de voltar ao contínuo. */
export const FOCUS_HOLD_MS = 3000

const NO_CONTROLS: CameraControls = { zoom: null, focusModes: [], pointsOfInterest: false }

function safeRead<T extends object>(read: (() => T) | undefined): Record<string, unknown> {
    try {
        return (read?.() ?? {}) as Record<string, unknown>
    } catch {
        return {}
    }
}

const isNumber = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value)

/** Lê o que o track aceita; cada leitura é protegida (Safari e Firefox não têm parte disso). */
export function cameraControls(track: MediaStreamTrack | null | undefined): CameraControls {
    if (!track) return NO_CONTROLS
    const capabilities = safeRead(track.getCapabilities?.bind(track))
    const settings = safeRead(track.getSettings?.bind(track))
    const supported = typeof navigator === "undefined" ? {} : safeRead(navigator.mediaDevices?.getSupportedConstraints?.bind(navigator.mediaDevices))
    const rawZoom = capabilities.zoom as { min?: unknown; max?: unknown; step?: unknown } | undefined
    const zoom =
        rawZoom && isNumber(rawZoom.min) && isNumber(rawZoom.max) && rawZoom.max > rawZoom.min
            ? { min: rawZoom.min, max: rawZoom.max, step: isNumber(rawZoom.step) && rawZoom.step > 0 ? rawZoom.step : 0 }
            : null
    const focusModes = Array.isArray(capabilities.focusMode) ? capabilities.focusMode.filter((mode): mode is string => typeof mode === "string") : []
    const pointsOfInterest = supported.pointsOfInterest === true || "pointsOfInterest" in settings
    return { zoom, focusModes, pointsOfInterest }
}

/** Zoom dentro da faixa do sensor, arredondado pelo `step`. */
export function clampZoom(value: number, range: ZoomRange): number {
    const stepped = range.step > 0 ? range.min + Math.round((value - range.min) / range.step) * range.step : value
    return Math.min(range.max, Math.max(range.min, stepped))
}

const advanced = (set: CameraConstraintSet): MediaTrackConstraints => ({ advanced: [set] })

/** Constraints do zoom do sensor. */
export function zoomConstraints(value: number, range: ZoomRange): MediaTrackConstraints {
    return advanced({ zoom: clampZoom(value, range) })
}

/**
 * Foco no ponto tocado: `single-shot` com o ponto quando houver; senão o `continuous` com o ponto; sem foco por ponto,
 * `null` (quem chama só pede um novo ciclo do contínuo). `manual` não serve: exige distância, não ponto.
 */
export function focusAtConstraints(point: FramePoint, controls: CameraControls): MediaTrackConstraints | null {
    if (!controls.pointsOfInterest) return null
    const pointsOfInterest = [{ x: point.x, y: point.y }]
    if (controls.focusModes.includes("single-shot")) return advanced({ focusMode: "single-shot", pointsOfInterest })
    if (controls.focusModes.includes("continuous")) return advanced({ focusMode: "continuous", pointsOfInterest })
    return advanced({ pointsOfInterest })
}

/** Volta ao foco contínuo (ou pede um novo ciclo dele); `null` sem suporte. */
export function continuousFocusConstraints(controls: CameraControls): MediaTrackConstraints | null {
    return controls.focusModes.includes("continuous") ? advanced({ focusMode: "continuous" }) : null
}

/** Aplica constraints sem deixar a falha subir: foco e zoom são melhorias, nunca impedem a foto. */
export async function applyTrackConstraints(track: MediaStreamTrack, constraints: MediaTrackConstraints): Promise<boolean> {
    try {
        await track.applyConstraints(constraints)
        return true
    } catch {
        return false
    }
}
