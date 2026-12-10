import type { ReactNode } from "react"
import { AppPermissionsProvider } from "@/features/auth/components/AppPermissionsProvider"
import { permissionList } from "@/lib/auth/context"
import { requirePageAuth } from "@/lib/auth/page"
import { TermsAcceptanceScreen } from "@/features/legal/components/TermsAcceptanceScreen"
import { isTermsAcceptancePending } from "@/features/legal/server/current"
import { AppRealtime } from "./AppRealtime"

/**
 * Guardas da área logada, comuns à casca (`(app)`) e às telas cheias sem casca (`(tela-cheia)`, ex.: o escaneador):
 * sessão válida (senão, entrada), aceite dos termos vigentes (senão, só a tela de aceite), as permissões do Perfix
 * (`usePermissions`/`Can`) e as assinaturas de tempo real. Toda guarda nova da área logada entra AQUI, para as duas.
 * `children` recebe as permissões (a casca filtra o menu por elas).
 */
export async function AppAreaGate({ children }: { children: (context: { permissions: string[]; userName: string }) => ReactNode | Promise<ReactNode> }) {
    const auth = await requirePageAuth()
    if (await isTermsAcceptancePending(auth.user.aceiteTermosVersao)) return <TermsAcceptanceScreen />
    const permissions = permissionList(auth)
    return (
        <AppPermissionsProvider permissions={permissions} roles={auth.roles}>
            <AppRealtime />
            {await children({ permissions, userName: auth.user.nome })}
        </AppPermissionsProvider>
    )
}
