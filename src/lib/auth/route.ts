import { DomainError, withRoute, type RouteArgs } from "@/lib/api/route"
import type { PermissionKey } from "@/lib/permissions/catalog"
import { isTermsAcceptancePending } from "@/features/legal/server/current"
import { assertPermission, requireAuth, type AuthContext } from "./context"

export const TERMS_ACCEPTANCE_REQUIRED_CODE = "TERMS_ACCEPTANCE_REQUIRED"
export const TERMS_ACCEPTANCE_REQUIRED_MESSAGE = "Aceite os termos de uso e a política de privacidade para continuar."

export interface AuthRouteOptions {
    /** Permissão do Perfix exigida (403 sem ela). */
    permission?: PermissionKey
    /** Rotas da própria conta usadas pela tela de aceite (ler e aceitar os termos, sair). */
    allowPendingTerms?: boolean
}

/** @throws {DomainError} 403 `TERMS_ACCEPTANCE_REQUIRED` com aceite pendente da versão vigente. */
export async function assertTermsAccepted(auth: AuthContext): Promise<void> {
    if (await isTermsAcceptancePending(auth.user.aceiteTermosVersao)) throw new DomainError(403, TERMS_ACCEPTANCE_REQUIRED_MESSAGE, TERMS_ACCEPTANCE_REQUIRED_CODE)
}

/**
 * Rota do app com sessão: 401 sem sessão válida, 403 com aceite dos termos pendente ou sem a permissão. Toda rota
 * autenticada do app passa por aqui (as públicas por token usam `requireApiToken`).
 */
export function withAuthRoute<P extends Record<string, string | string[]> = Record<string, never>>(handler: (args: RouteArgs<P> & { auth: AuthContext }) => Promise<Response>, options: AuthRouteOptions = {}) {
    return withRoute<P>(async (args) => {
        const auth = await requireAuth()
        if (!options.allowPendingTerms) await assertTermsAccepted(auth)
        if (options.permission) assertPermission(auth, options.permission)
        return handler({ ...args, auth })
    })
}
