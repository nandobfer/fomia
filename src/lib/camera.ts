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

/** A permissão comum de câmera está concedida (consulta que falha ou não existe conta como "não sabemos"). */
async function cameraPermissionGranted(): Promise<boolean> {
    try {
        const status = await navigator.permissions?.query({ name: "camera" as PermissionName })
        return status?.state === "granted"
    } catch {
        return false
    }
}

/**
 * Recusa do pedido com zoom que ainda deixa abrir sem ele: o zoom recusado ou, no Chromium, o `NotAllowedError` do
 * controle de movimento/zoom (PTZ) bloqueado com a câmera comum concedida. Uma negativa real da câmera continua subindo.
 */
async function retryWithoutZoom(error: unknown): Promise<boolean> {
    if (zoomRejected(error)) return true
    return errorField(error, "name") === "NotAllowedError" && (await cameraPermissionGranted())
}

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
 * conhece o `zoom`, cada tentativa pede também o acesso ao zoom do sensor; se esse pedido for recusado (inclusive o
 * PTZ bloqueado com a câmera comum concedida), a mesma lente abre sem ele (fica o zoom digital).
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
                if (!(await retryWithoutZoom(error))) throw error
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

/** Ponto central do quadro: a região padrão de medição do foco contínuo. */
export const CENTER_POINT: FramePoint = { x: 0.5, y: 0.5 }

/** Quanto tempo o foco mede no ponto tocado antes de voltar à região padrão (centro). */
export const FOCUS_HOLD_MS = 3000

/**
 * Volta à região padrão: o contínuo com o ponto central, substituindo a região tocada (reenviar só o `focusMode` não
 * troca a região). `null` sem foco por ponto ou sem contínuo.
 */
export function defaultFocusRegionConstraints(controls: CameraControls): MediaTrackConstraints | null {
    if (!controls.pointsOfInterest || !controls.focusModes.includes("continuous")) return null
    return advanced({ focusMode: "continuous", pointsOfInterest: [{ ...CENTER_POINT }] })
}

/**
 * Rotação entre o quadro exibido e o do sensor, quando dá para saber: o `pointsOfInterest` vai nos eixos do sensor (no
 * Android, o Chromium o passa direto para a região de medição do Camera2, sem girar). No Android e no ChromeOS o
 * quadro exibido já vem girado conforme a orientação do sensor (0°, 90°, 180° ou 270°), que a Web não expõe: um
 * quadro em pé serve tanto para 90° quanto para 270°, e o ponto poderia ir para o lado oposto. Nesses casos, `null`:
 * o toque só pede um novo ciclo do contínuo, sem prometer foco no ponto. Nas demais plataformas o quadro não é girado: 0.
 */
export function knownSensorRotation({ platform, userAgent }: { platform: string; userAgent: string }): 0 | null {
    if (/^(Android|Chrome OS|ChromeOS)$/i.test(platform) || /Android|CrOS/i.test(userAgent)) return null
    return 0
}

/** `knownSensorRotation` do navegador atual. */
export function deviceSensorRotation(): 0 | null {
    if (typeof navigator === "undefined") return null
    const platform = (navigator as Navigator & { userAgentData?: { platform?: string } }).userAgentData?.platform ?? ""
    return knownSensorRotation({ platform, userAgent: navigator.userAgent ?? "" })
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
