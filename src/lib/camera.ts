/**
 * Câmera do navegador (`getUserMedia`), compartilhada pelo escaneador e pela captura de fotos. O `capture` do
 * `<input type="file">` não escolhe a lente no Android (o Chrome só repassa sim/não ao app de câmera, que costuma
 * reabrir na última lente usada): quem precisa garantir a traseira abre a câmera por aqui.
 */

/** Por que a câmera não abriu. */
export type CameraError = "inseguro" | "permissao" | "sem-camera" | "falha"

/** Lente pedida: traseira (`environment`) ou frontal (`user`). */
export type CameraFacing = "environment" | "user"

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
 * Constraints da foto: a lente pedida (`exact` na primeira tentativa, `ideal` na reserva) e a maior resolução que o
 * aparelho suportar até 4K, para a nota fiscal ficar legível.
 */
export function photoConstraints(facing: CameraFacing, lens: "exact" | "ideal" = "exact"): MediaStreamConstraints {
    return { video: { facingMode: { [lens]: facing }, width: { ideal: 3840 }, height: { ideal: 2160 } }, audio: false }
}

/** Erros de "essa lente não existe aqui": só eles relaxam a lente (permissão negada não tenta de novo). */
const LENS_UNAVAILABLE = new Set(["OverconstrainedError", "NotFoundError"])

/**
 * Abre a câmera da foto na lente pedida. Primeiro exige a lente (`exact`): com `ideal`, o navegador pesa a lente junto
 * com a resolução e pode entregar a frontal quando ela chega mais perto de 4K. Sem essa lente (webcam do desktop,
 * aparelho de uma câmera só, navegador sem `facingMode`), relaxa para `ideal` e recebe a câmera que houver.
 * `stillWanted` é consultado logo antes da segunda tentativa: se quem pediu já desistiu (fechou, trocou de lente), não
 * chama o `getUserMedia` de novo (nem pedido de permissão, nem câmera acesa) e rejeita com `AbortError`.
 */
export async function openCameraStream(facing: CameraFacing, stillWanted: () => boolean = () => true): Promise<MediaStream> {
    try {
        return await navigator.mediaDevices.getUserMedia(photoConstraints(facing, "exact"))
    } catch (error) {
        const name = typeof error === "object" && error !== null && "name" in error ? String((error as { name: unknown }).name) : ""
        if (!LENS_UNAVAILABLE.has(name)) throw error
        if (!stillWanted()) throw new DOMException("A abertura da câmera foi cancelada.", "AbortError")
        return navigator.mediaDevices.getUserMedia(photoConstraints(facing, "ideal"))
    }
}

/** Quantas câmeras o aparelho tem (lido depois da permissão, quando a lista é completa); `0` se não der para saber. */
export async function countVideoInputs(): Promise<number> {
    try {
        const devices = (await navigator.mediaDevices.enumerateDevices?.()) ?? []
        return devices.filter((device) => device.kind === "videoinput").length
    } catch {
        return 0
    }
}
