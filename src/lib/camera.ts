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
 * aparelho suportar até 4K, para a nota fiscal ficar legível. Com `zoom`, pede também o acesso ao zoom do sensor: no
 * Chromium, sem esse pedido (permissão PTZ), o `getCapabilities()` não expõe o zoom.
 */
export function photoConstraints(lens: "exact" | "ideal" = "exact", zoom = false): MediaStreamConstraints {
    const video: MediaTrackConstraints & { zoom?: boolean } = { facingMode: { [lens]: "environment" }, width: { ideal: 3840 }, height: { ideal: 2160 } }
    if (zoom) video.zoom = true
    return { video, audio: false }
}

/** Erros de "essa lente não existe aqui": só eles relaxam a lente (permissão negada não tenta de novo). */
const LENS_UNAVAILABLE = new Set(["OverconstrainedError", "NotFoundError"])

const errorField = (error: unknown, field: "name" | "constraint") =>
    typeof error === "object" && error !== null && field in error ? String((error as Record<string, unknown>)[field]) : ""

/** O pedido de zoom foi recusado (o navegador não entende ou a câmera não tem): abre sem ele, com zoom digital. */
const zoomRejected = (error: unknown) => errorField(error, "name") === "TypeError" || (errorField(error, "name") === "OverconstrainedError" && errorField(error, "constraint") === "zoom")

/** O navegador conhece o constraint `zoom` (Chromium); só então o acesso ao zoom do sensor é pedido. */
function zoomConstraintSupported(): boolean {
    try {
        return (navigator.mediaDevices?.getSupportedConstraints?.() as Record<string, unknown> | undefined)?.zoom === true
    } catch {
        return false
    }
}

const cancelled = () => new DOMException("A abertura da câmera foi cancelada.", "AbortError")

/**
 * Abre a câmera traseira da foto. Primeiro exige a lente (`exact`): com `ideal`, o navegador pesa a lente junto com a
 * resolução e pode entregar a frontal quando ela chega mais perto de 4K. Sem traseira (webcam do desktop, aparelho de
 * uma câmera só, navegador sem `facingMode`), relaxa para `ideal` e recebe a câmera que houver. Quando o navegador
 * conhece o `zoom`, cada tentativa pede também o acesso ao zoom do sensor; se esse pedido for recusado, a mesma lente
 * abre sem ele (fica o zoom digital).
 * `stillWanted` é consultado antes de cada nova tentativa: se quem pediu já desistiu (fechou), não chama o
 * `getUserMedia` de novo (nem pedido de permissão, nem câmera acesa) e rejeita com `AbortError`.
 */
export async function openCameraStream(stillWanted: () => boolean = () => true): Promise<MediaStream> {
    const withZoom = zoomConstraintSupported()
    const open = async (lens: "exact" | "ideal") => {
        if (withZoom) {
            try {
                return await navigator.mediaDevices.getUserMedia(photoConstraints(lens, true))
            } catch (error) {
                if (!zoomRejected(error)) throw error
                if (!stillWanted()) throw cancelled()
            }
        }
        return navigator.mediaDevices.getUserMedia(photoConstraints(lens))
    }
    try {
        return await open("exact")
    } catch (error) {
        if (!LENS_UNAVAILABLE.has(errorField(error, "name"))) throw error
        if (!stillWanted()) throw cancelled()
        return open("ideal")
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
 * Foco no ponto tocado: o `continuous` com o ponto quando houver (no Android, o Chromium só reconfigura a prévia
 * repetida e não dispara o gatilho do `single-shot`: o contínuo é o modo que de fato refoca na região); senão o
 * `single-shot` com o ponto; sem foco por ponto, `null` (quem chama só pede um novo ciclo do contínuo). `manual` não
 * serve: exige distância, não ponto.
 */
export function focusAtConstraints(point: FramePoint, controls: CameraControls): MediaTrackConstraints | null {
    if (!controls.pointsOfInterest) return null
    const pointsOfInterest = [{ x: point.x, y: point.y }]
    if (controls.focusModes.includes("continuous")) return advanced({ focusMode: "continuous", pointsOfInterest })
    if (controls.focusModes.includes("single-shot")) return advanced({ focusMode: "single-shot", pointsOfInterest })
    return advanced({ pointsOfInterest })
}

/** Volta ao foco contínuo (ou pede um novo ciclo dele); `null` sem suporte. */
export function continuousFocusConstraints(controls: CameraControls): MediaTrackConstraints | null {
    return controls.focusModes.includes("continuous") ? advanced({ focusMode: "continuous" }) : null
}

/**
 * Rotação (graus, sentido horário) entre o quadro do sensor e o quadro exibido, para levar o ponto tocado aos eixos do
 * sensor (o Chromium no Android passa o `pointsOfInterest` direto para a região de medição do Camera2, sem girar).
 * Lê a plataforma e o ângulo da tela; fora do Android, 0. Ver `estimateSensorRotation`.
 */
export function deviceSensorRotation(frameWidth: number, frameHeight: number): number {
    if (typeof navigator === "undefined" || typeof window === "undefined") return 0
    const platform = (navigator as Navigator & { userAgentData?: { platform?: string } }).userAgentData?.platform ?? ""
    const android = platform === "Android" || /Android/i.test(navigator.userAgent)
    const legacyAngle = (window as Window & { orientation?: unknown }).orientation
    const screenAngle = window.screen?.orientation?.angle ?? (typeof legacyAngle === "number" ? legacyAngle : 0)
    return estimateSensorRotation({ android, screenAngle, frameWidth, frameHeight })
}

/**
 * O sensor entrega quadros deitados (lado maior na horizontal) e o Android os gira para a tela: a câmera traseira tem
 * quase sempre orientação 90° (celulares) e às vezes 0° (tablets deitados de fábrica). A rotação é
 * `(orientação - ângulo da tela) mod 360`, e a que vale é a que bate com o formato do quadro exibido (em pé ⇒ 90°/270°).
 */
export function estimateSensorRotation({ android, screenAngle, frameWidth, frameHeight }: { android: boolean; screenAngle: number; frameWidth: number; frameHeight: number }): number {
    if (!android || !(frameWidth > 0) || !(frameHeight > 0)) return 0
    const upright = frameHeight > frameWidth
    for (const sensor of [90, 0]) {
        const rotation = (((sensor - screenAngle) % 360) + 360) % 360
        if ((rotation % 180 !== 0) === upright) return rotation
    }
    return 0
}

/** Ponto do quadro exibido (0–1) → ponto nos eixos do sensor, desfazendo a rotação horária `rotation`. */
export function displayToSensorPoint(point: FramePoint, rotation: number): FramePoint {
    switch ((((rotation % 360) + 360) % 360) as 0 | 90 | 180 | 270) {
        case 90:
            return { x: point.y, y: 1 - point.x }
        case 180:
            return { x: 1 - point.x, y: 1 - point.y }
        case 270:
            return { x: 1 - point.y, y: point.x }
        default:
            return { x: point.x, y: point.y }
    }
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
