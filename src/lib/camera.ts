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
 * Constraints da foto: a lente pedida como `ideal` (sem ela, o aparelho entrega a câmera que tiver, em vez de falhar)
 * e a maior resolução que o aparelho suportar até 4K, para a nota fiscal ficar legível.
 */
export function photoConstraints(facing: CameraFacing): MediaStreamConstraints {
    return { video: { facingMode: { ideal: facing }, width: { ideal: 3840 }, height: { ideal: 2160 } }, audio: false }
}

/** Abre a câmera da foto na lente pedida. */
export function openCameraStream(facing: CameraFacing): Promise<MediaStream> {
    return navigator.mediaDevices.getUserMedia(photoConstraints(facing))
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
