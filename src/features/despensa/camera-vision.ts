import { z } from "zod"
import { CAMERA_VISION_MODEL_IDS, DEFAULT_CAMERA_VISION_MODEL, type CameraVisionConfig } from "@/lib/camera-vision/models"

/**
 * Reconhecimento da câmera da foto (FOM-8): o modelo roda no aparelho, sem provedor de IA. A escolha fica na aba
 * "Câmera da foto" do hub Agentes (`ai_feature_settings`, chave `camera-visao`).
 */

export const CAMERA_VISION_TAB_ID = "camera-da-foto"
export const CAMERA_VISION_LABEL = "Câmera da foto"
export const CAMERA_VISION_SETTINGS_KEY = "camera-visao"

export const cameraVisionSettingsSchema = z.object({
    enabled: z.boolean(),
    model: z.enum(CAMERA_VISION_MODEL_IDS, { error: "Escolha um modelo de reconhecimento." }),
})

export type CameraVisionSettings = z.infer<typeof cameraVisionSettingsSchema>

export const CAMERA_VISION_DEFAULTS: CameraVisionSettings = { enabled: true, model: DEFAULT_CAMERA_VISION_MODEL }

export interface CameraVisionSettingsDto {
    settings: CameraVisionSettings
    isDefault: boolean
}

/** O que a câmera recebe: o modelo, ou `null` com o reconhecimento desligado. */
export const cameraVisionConfigOf = (settings: CameraVisionSettings): CameraVisionConfig | null => (settings.enabled ? { model: settings.model } : null)
