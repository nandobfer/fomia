import { ok } from "@/lib/api/responses"
import { withAuthRoute } from "@/lib/auth/route"
import { listUsers } from "@/features/users/server/service"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

/** GET /api/users — contas de acesso (`users.view`). */
export const GET = withAuthRoute(async () => ok(await listUsers()), { permission: "users.view" })
