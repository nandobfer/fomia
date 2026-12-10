import { loadAgentSettings, persistAgentSettings } from "@nandobfer/integracoes/ia/agents/server"
import type { CameraVisionConfig } from "@/lib/camera-vision/models"
import { CAMERA_VISION_DEFAULTS, CAMERA_VISION_SETTINGS_KEY, cameraVisionConfigOf, cameraVisionSettingsSchema, type CameraVisionSettings, type CameraVisionSettingsDto } from "../camera-vision"

/**
 * Configuração do reconhecimento da câmera da foto, no mesmo documento das features de IA da central
 * (`ai_feature_settings`): gravar audita (`FeatureIA`) e avisa o app. Sem nada salvo (ou inválido), o padrão: ligado,
 * com o MagicTouch clássico.
 */

export const loadCameraVisionSettings = () => loadAgentSettings(CAMERA_VISION_SETTINGS_KEY, cameraVisionSettingsSchema, CAMERA_VISION_DEFAULTS)

export async function getCameraVisionSettingsDto(): Promise<CameraVisionSettingsDto> {
    const { settings, isDefault } = await loadCameraVisionSettings()
    return { settings, isDefault }
}

export async function saveCameraVisionSettings(input: CameraVisionSettings, actorId: string): Promise<CameraVisionSettingsDto> {
    const before = await loadCameraVisionSettings()
    await persistAgentSettings(CAMERA_VISION_SETTINGS_KEY, input, actorId, before)
    return getCameraVisionSettingsDto()
}

/** Para a câmera de quem usa a despensa: só o modelo (sem segredo), ou `null` desligado. */
export async function getCameraVisionConfig(): Promise<CameraVisionConfig | null> {
    return cameraVisionConfigOf((await loadCameraVisionSettings()).settings)
}
