import type { IntegrationDefinition } from "@nandobfer/integracoes"
import type { IntegrationAction, IntegrationPermissionCheck, IntegrationsActor } from "@nandobfer/integracoes/server"
import { can, getAuthContext, type AuthContext } from "@/lib/auth/context"
import type { PermissionKey } from "@/lib/permissions/catalog"
import { isTermsAcceptancePending } from "@/features/legal/server/current"

/**
 * Autorização da central de integrações pelo Perfix: a mesma chave vale para todas as integrações (o app não tem
 * permissão por integração). Ver, testar e ler logs exigem `integrations.view`; editar e revelar um campo privado,
 * `integrations.edit`; explorar a API, `integrations.explore`; rodar rotina agora, `integrations.crons.run`.
 */

export const ACTION_PERMISSION: Record<IntegrationAction, PermissionKey> = {
    view: "integrations.view",
    test: "integrations.view",
    logs: "integrations.view",
    edit: "integrations.edit",
    reveal: "integrations.edit",
    explore: "integrations.explore",
    run: "integrations.crons.run",
}

const json = (status: number, error: string, code: string) => Response.json({ success: false, error, code }, { status })

/** Sessão válida, termos aceitos e a permissão da ação (401/403 em JSON). */
export async function authorizeIntegrationRequest(...[, action]: [request: Request, action: IntegrationAction, definition: IntegrationDefinition | null]): Promise<IntegrationsActor | Response> {
    const auth = await getAuthContext()
    if (!auth) return json(401, "Entre para continuar.", "UNAUTHENTICATED")
    if (await isTermsAcceptancePending(auth.user.aceiteTermosVersao)) return json(403, "Aceite os termos de uso e a política de privacidade para continuar.", "TERMS_ACCEPTANCE_REQUIRED")
    if (!can(auth, ACTION_PERMISSION[action])) return json(403, "Você não tem permissão para esta ação.", "FORBIDDEN")
    return { id: auth.userId }
}

/** O que a pessoa pode fazer em cada integração (lista filtrada e editor somente leitura sem `edit`). */
export const permissionCheckFor =
    (auth: Pick<AuthContext, "effective"> | null): IntegrationPermissionCheck =>
    (action) =>
        can(auth, ACTION_PERMISSION[action])

export async function integrationPermissions(): Promise<IntegrationPermissionCheck> {
    return permissionCheckFor(await getAuthContext())
}
