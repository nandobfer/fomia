import { forbidden, redirect } from "next/navigation"
import type { PermissionKey } from "@/lib/permissions/catalog"
import { SIGN_IN_PATH } from "./paths"
import { can, getAuthContext, type AuthContext } from "./context"

/**
 * Guardas das PÁGINAS (Server Components): sem sessão válida → entrada; sem a permissão → 403 (`forbidden.tsx`). As
 * APIs conferem de novo (`withAuthRoute`).
 */
export async function requirePageAuth(): Promise<AuthContext> {
    const auth = await getAuthContext()
    if (!auth) redirect(SIGN_IN_PATH)
    return auth
}

export async function requirePagePermission(key: PermissionKey): Promise<AuthContext> {
    const auth = await requirePageAuth()
    if (!can(auth, key)) forbidden()
    return auth
}
