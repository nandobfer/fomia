import { ok } from "@/lib/api/responses"
import { parseBody } from "@/lib/api/route"
import { withAuthRoute } from "@/lib/auth/route"
import { cameraVisionSettingsSchema } from "@/features/despensa/camera-vision"
import { getCameraVisionSettingsDto, saveCameraVisionSettings } from "@/features/despensa/server/camera-vision-settings"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

/** GET /api/despensa/camera/configuracao — configuração do reconhecimento (aba "Câmera da foto" do hub "Agentes"). */
export const GET = withAuthRoute(async () => ok(await getCameraVisionSettingsDto()), { permission: "integrations.view" })

/** PUT /api/despensa/camera/configuracao — grava ligado e modelo (auditoria `FeatureIA`). */
export const PUT = withAuthRoute(
    async ({ req, auth }) => {
        const body = await parseBody(req, cameraVisionSettingsSchema)
        if (!body.ok) return body.response
        return ok(await saveCameraVisionSettings(body.data, auth.userId))
    },
    { permission: "integrations.edit" },
)
