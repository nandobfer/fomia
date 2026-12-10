import { Camera, CameraOff, RotateCcw } from "lucide-react"
import { Button } from "@/components/ui/button"
import type { CaptureError } from "./use-camera-stream"

export const CAMERA_CAPTURE_ERROR_MESSAGES: Record<CaptureError, string> = {
    inseguro: "A câmera só funciona em conexão segura (HTTPS).",
    permissao: "Permita o acesso à câmera para tirar a foto.",
    "sem-camera": "Nenhuma câmera encontrada.",
    falha: "Não foi possível abrir a câmera.",
    reproducao: "Não foi possível mostrar a imagem da câmera.",
}

/** Câmera que não abriu: o motivo, "Tentar novamente" e a câmera do aparelho (`<input capture>`). */
export function CameraErrorOverlay({ error, onRetry, onFallback }: { error: CaptureError; onRetry: () => void; onFallback: () => void }) {
    return (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-4 bg-black/70 px-6 text-center" data-testid="camera-capture-error">
            <CameraOff className="h-10 w-10" aria-hidden />
            <p role="alert" className="max-w-xs text-base font-medium drop-shadow-md">
                {CAMERA_CAPTURE_ERROR_MESSAGES[error]}
            </p>
            <div className="flex flex-wrap justify-center gap-2">
                <Button type="button" variant="secondary" className="h-11 gap-2 shadow-md" onClick={onRetry}>
                    <RotateCcw className="h-4 w-4" aria-hidden />
                    Tentar novamente
                </Button>
                <Button type="button" variant="secondary" className="h-11 gap-2 shadow-md" onClick={onFallback}>
                    <Camera className="h-4 w-4" aria-hidden />
                    Usar câmera do aparelho
                </Button>
            </div>
        </div>
    )
}
