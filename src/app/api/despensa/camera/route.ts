import { ok } from "@/lib/api/responses"
import { withAuthRoute } from "@/lib/auth/route"
import { getCameraVisionConfig } from "@/features/despensa/server/camera-vision-settings"
import type { CameraVisionConfig } from "@/lib/camera-vision/models"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

/** GET /api/despensa/camera — reconhecimento da câmera da foto: o modelo escolhido, ou `null` desligado. */
export const GET = withAuthRoute(async () => ok<{ vision: CameraVisionConfig | null }>({ vision: await getCameraVisionConfig() }), { permission: "pantry.use" })
