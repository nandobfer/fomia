"use client"

import { useQuery } from "@tanstack/react-query"
import { api, unwrapApi } from "@/lib/api"
import type { CameraVisionConfig } from "@/lib/camera-vision/models"
import type { ApiResponse } from "@/lib/types/api"

export const cameraVisionKeys = {
    all: ["despensa", "camera"] as const,
    settings: ["despensa", "camera", "configuracao"] as const,
}

/**
 * Reconhecimento da câmera da foto para quem usa a despensa: o modelo, ou `null` (desligado, ainda carregando ou falha
 * na consulta). Nunca bloqueia a câmera: sem resposta, ela abre como na FOM-7.
 */
export function useCameraVisionSettings(): CameraVisionConfig | null {
    const query = useQuery({
        queryKey: cameraVisionKeys.all,
        queryFn: async () => unwrapApi((await api.get<ApiResponse<{ vision: CameraVisionConfig | null }>>("/despensa/camera")).data).vision,
        staleTime: 5 * 60_000,
        retry: 1,
    })
    return query.data ?? null
}
