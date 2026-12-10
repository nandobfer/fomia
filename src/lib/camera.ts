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
 * Resolução pedida: a foto quer o máximo até 4K (nota fiscal legível); o leitor de código de barras, 1080p (pixels
 * suficientes por barra sem pesar no decodificador em WASM do iOS). Sem pedido, o Chrome entrega ~640×480.
 */
export const CAMERA_RESOLUTION = {
    photo: { width: 3840, height: 2160 },
    scanner: { width: 1920, height: 1080 },
} as const

export type CameraResolution = keyof typeof CAMERA_RESOLUTION

/**
 * Constraints da câmera traseira (`exact` na primeira tentativa, `ideal` na reserva) na resolução pedida (padrão: a da
 * foto). Com `zoom`, pede também o acesso ao zoom do sensor: no Chromium, sem esse pedido (permissão PTZ), o
 * `getCapabilities()` não expõe o zoom.
 */
export function photoConstraints(lens: "exact" | "ideal" = "exact", zoom = false, resolution: CameraResolution = "photo"): MediaStreamConstraints {
    const { width, height } = CAMERA_RESOLUTION[resolution]
    const video: MediaTrackConstraints & { zoom?: boolean } = { facingMode: { [lens]: "environment" }, width: { ideal: width }, height: { ideal: height } }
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
 * Abre a câmera traseira (da foto ou, com `resolution: "scanner"`, do leitor de código de barras). Primeiro exige a lente (`exact`): com `ideal`, o navegador pesa a lente junto com a
 * resolução e pode entregar a frontal quando ela chega mais perto de 4K. Sem traseira (webcam do desktop, aparelho de
 * uma câmera só, navegador sem `facingMode`), relaxa para `ideal` e recebe a câmera que houver. Quando o navegador
 * conhece o `zoom`, cada tentativa pede também o acesso ao zoom do sensor; se esse pedido for recusado (inclusive o
 * PTZ bloqueado com a câmera comum concedida), a mesma lente abre sem ele (fica o zoom digital).
 * `stillWanted` é consultado antes de cada nova tentativa: se quem pediu já desistiu (fechou), não chama o
 * `getUserMedia` de novo (nem pedido de permissão, nem câmera acesa) e rejeita com `AbortError`.
 */
export async function openCameraStream(stillWanted: () => boolean = () => true, { resolution = "photo" }: { resolution?: CameraResolution } = {}): Promise<MediaStream> {
    const withZoom = zoomConstraintSupported()
    const open = async (lens: "exact" | "ideal") => {
        if (withZoom) {
            try {
                return await navigator.mediaDevices.getUserMedia(photoConstraints(lens, true, resolution))
            } catch (error) {
                if (!(await retryWithoutZoom(error))) throw error
                if (!stillWanted()) throw cancelled()
            }
        }
        return navigator.mediaDevices.getUserMedia(photoConstraints(lens, false, resolution))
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

/** Faixa da distância de foco manual (`getCapabilities().focusDistance`) e a distância atual, quando informada. */
export interface FocusDistanceRange {
    min: number
    max: number
    current: number | null
}

/** Controles que o track aceita: zoom do sensor, modos de foco, distância de foco e foco por ponto (`pointsOfInterest`). */
export interface CameraControls {
    zoom: ZoomRange | null
    focusModes: string[]
    pointsOfInterest: boolean
    focusDistance?: FocusDistanceRange | null
}

/** Ponto do quadro em coordenadas normalizadas (0–1), como o `pointsOfInterest` espera. */
export interface FramePoint {
    x: number
    y: number
}

/** Constraints da Image Capture que o `lib.dom` ainda não tipa. */
type CameraConstraintSet = MediaTrackConstraintSet & { zoom?: number; focusMode?: string; focusDistance?: number; pointsOfInterest?: FramePoint[] }

const NO_CONTROLS: CameraControls = { zoom: null, focusModes: [], pointsOfInterest: false, focusDistance: null }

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
    const rawDistance = capabilities.focusDistance as { min?: unknown; max?: unknown } | undefined
    const focusDistance =
        rawDistance && isNumber(rawDistance.min) && isNumber(rawDistance.max) && rawDistance.max >= rawDistance.min
            ? { min: rawDistance.min, max: rawDistance.max, current: isNumber(settings.focusDistance) ? settings.focusDistance : null }
            : null
    return { zoom, focusModes, pointsOfInterest, focusDistance }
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
 * Reinício da busca de foco: o `manual` na distância atual (ou, sem ela, no máximo da faixa). No Android, o Chromium
 * grava o contínuo sempre com o mesmo pedido ao Camera2 (reenviá-lo não faz nada) e não aplica o `single-shot` na
 * prévia; trocar o modo de foco zera o algoritmo, então `manual` → `continuous` é o que de fato faz a câmera buscar o
 * foco de novo. `null` sem `manual`, sem a faixa de distância ou sem contínuo para voltar.
 */
export function focusRestartConstraints(controls: CameraControls): MediaTrackConstraints | null {
    const range = controls.focusDistance
    if (!range || !controls.focusModes.includes("manual") || !controls.focusModes.includes("continuous")) return null
    const distance = range.current !== null && range.current >= range.min && range.current <= range.max ? range.current : range.max
    return advanced({ focusMode: "manual", focusDistance: distance })
}

/** Quanto tempo o `manual` fica antes de voltar ao contínuo: o bastante para chegar ao pedido repetido do sensor. */
export const FOCUS_RESTART_MS = 150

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

/** Rotação (sentido horário) que leva o quadro do sensor ao quadro exibido. */
export type SensorRotation = 0 | 90 | 180 | 270

/**
 * Rotação entre o quadro exibido e o do sensor: o `pointsOfInterest` vai nos eixos do sensor (no Android, o Chromium o
 * passa direto para a região de medição do Camera2, sem girar). No Android o quadro exibido já vem girado pela
 * orientação do sensor, que a Web não expõe: assume a traseira a 90° (quase todos os celulares; a 270° o ponto vai ao
 * lado oposto, mas a busca de foco recomeça igual), descontando a rotação da tela. No ChromeOS não há orientação
 * padrão confiável: `null` (o toque só reinicia a busca, sem ponto). Nas demais plataformas o quadro não é girado: 0.
 */
export function sensorRotation({ platform, userAgent, screenAngle }: { platform: string; userAgent: string; screenAngle: number }): SensorRotation | null {
    if (/^(Chrome OS|ChromeOS)$/i.test(platform) || /CrOS/i.test(userAgent)) return null
    if (!/^Android$/i.test(platform) && !/Android/i.test(userAgent)) return 0
    const angle = Number.isFinite(screenAngle) ? Math.round(screenAngle / 90) * 90 : 0
    return ((((90 - angle) % 360) + 360) % 360) as SensorRotation
}

/** `sensorRotation` do navegador atual. */
export function deviceSensorRotation(): SensorRotation | null {
    if (typeof navigator === "undefined") return null
    const platform = (navigator as Navigator & { userAgentData?: { platform?: string } }).userAgentData?.platform ?? ""
    const screenAngle = typeof screen === "undefined" ? 0 : (screen.orientation?.angle ?? 0)
    return sensorRotation({ platform, userAgent: navigator.userAgent ?? "", screenAngle })
}

const unit = (value: number) => Math.min(1, Math.max(0, value))

/** Ponto do quadro exibido nos eixos do sensor, desfazendo a rotação; limitado a [0,1]. */
export function sensorPointOf(point: FramePoint, rotation: SensorRotation): FramePoint {
    const { x, y } = point
    const turned = rotation === 90 ? { x: y, y: 1 - x } : rotation === 180 ? { x: 1 - x, y: 1 - y } : rotation === 270 ? { x: 1 - y, y: x } : { x, y }
    return { x: unit(turned.x), y: unit(turned.y) }
}

/** Faixa plausível da distância mínima de foco (m): fora dela, o valor vem de lente não calibrada ou sem foco. */
export const MIN_FOCUS_RANGE = { min: 0.03, max: 0.6 } as const

/**
 * Distância mínima de foco da lente (m), quando plausível; senão `null`. O Chromium no Android entrega
 * `focusDistance.min` já em metros (`1 / LENS_INFO_MINIMUM_FOCUS_DISTANCE`, que o Camera2 dá em dioptrias); lente de
 * foco fixo dá 0, e lente com calibração "não calibrada" pode dar valor sem sentido.
 */
export function minFocusDistanceOf(controls: CameraControls): number | null {
    const min = controls.focusDistance?.min
    if (!isNumber(min) || min < MIN_FOCUS_RANGE.min || min > MIN_FOCUS_RANGE.max) return null
    return min
}

/** Largura de um EAN-13 (m), com as margens claras. */
export const BARCODE_WIDTH_M = 0.037
/**
 * O código enche essa fração da largura da mira na distância de leitura: a mira inteira, porque é o enquadramento que
 * a tela pede (com menos, quem enche a mira chega mais perto que a distância de leitura e sai da faixa de foco).
 */
export const SCANNER_FILL = 1
/** Distância de leitura: a mínima de foco com esta folga (o foco não fica no limite da lente). */
export const SCANNER_FOCUS_MARGIN = 1.3
/**
 * Largura do quadro (eixo horizontal da prévia em retrato) a 1×, por metro de distância: campo de visão típico do lado
 * curto de uma lente principal num quadro 16:9 (~41°). Valor de partida, a calibrar pelo painel `?diagnostico=camera`.
 */
export const FRAME_WIDTH_PER_METER = 0.75
/** Teto do zoom de abertura do leitor com zoom do sensor. */
export const SCANNER_MAX_OPENING_ZOOM = 4
/** Zoom de abertura do leitor sem a distância mínima de foco (ou sem as medidas da prévia). */
export const SCANNER_DEFAULT_OPENING_ZOOM = 2
/** Teto do zoom digital do leitor: acima disso a prévia ampliada fica mole. */
export const SCANNER_DIGITAL_ZOOM_MAX = 2

/**
 * Zoom de abertura do leitor: aquele em que um EAN-13 enche `SCANNER_FILL` da mira com o celular na distância de
 * leitura (`minFocus × SCANNER_FOCUS_MARGIN`), para que a mira só fique cheia onde a lente foca. `frameFraction` é a
 * fração da largura do quadro (a 1×) que a mira cobre na tela (parte visível do quadro × largura da mira na prévia).
 * Fica entre 1× e o teto (máximo do sensor e `SCANNER_MAX_OPENING_ZOOM`; sem zoom do sensor, `SCANNER_DIGITAL_ZOOM_MAX`),
 * arredondado para cima a 0,1 (mais zoom: a mira enche um pouco mais longe, nunca mais perto). Com o teto abaixo do
 * necessário, a mira cheia fica mais perto que a distância de leitura (`scannerFillDistance`): aí valem a dica de
 * distância e o "Muito perto". Sem `minFocus` ou sem `frameFraction`, `SCANNER_DEFAULT_OPENING_ZOOM` dentro do teto.
 */
export function scannerOpeningZoom({ minFocus, frameFraction, sensorMax }: { minFocus: number | null; frameFraction: number | null; sensorMax: number | null }): number {
    const ceiling = Math.max(1, sensorMax === null ? SCANNER_DIGITAL_ZOOM_MAX : Math.min(sensorMax, SCANNER_MAX_OPENING_ZOOM))
    const clamp = (value: number) => Math.min(ceiling, Math.max(1, value))
    if (minFocus === null || frameFraction === null || !(frameFraction > 0)) return clamp(SCANNER_DEFAULT_OPENING_ZOOM)
    const distance = minFocus * SCANNER_FOCUS_MARGIN
    const aimWidth = FRAME_WIDTH_PER_METER * distance * Math.min(1, frameFraction)
    return clamp(Math.ceil(((SCANNER_FILL * aimWidth) / BARCODE_WIDTH_M) * 10 - 1e-9) / 10)
}

/** Distância (m) em que um EAN-13 enche a mira inteira com esse zoom: a distância a que a tela leva a pessoa. */
export function scannerFillDistance({ zoom, frameFraction }: { zoom: number; frameFraction: number }): number {
    return (BARCODE_WIDTH_M * zoom) / (FRAME_WIDTH_PER_METER * Math.min(1, frameFraction))
}

/** A distância mínima de foco em cm, arredondada para cima de 5 em 5 (o texto da dica). */
export function focusFromCm(minFocus: number): number {
    // Em milímetros inteiros antes de dividir: 0,15 × 100 dá 15,000…02 em ponto flutuante.
    return Math.ceil(Math.round(minFocus * 1000) / 50) * 5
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
