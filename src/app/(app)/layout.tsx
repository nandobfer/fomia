import type { ReactNode } from "react"
import { AppPermissionsProvider } from "@/features/auth/components/AppPermissionsProvider"
import { permissionList } from "@/lib/auth/context"
import { requirePageAuth } from "@/lib/auth/page"
import { themeAssetUrl } from "@/lib/theme/assets"
import { AppLayoutShell } from "@/features/layout/components/AppLayoutShell"
import { AppRealtime } from "@/features/layout/components/AppRealtime"
import { TermsAcceptanceScreen } from "@/features/legal/components/TermsAcceptanceScreen"
import { isTermsAcceptancePending } from "@/features/legal/server/current"
import { getThemeState } from "@/features/theme/server/state"

/**
 * Área logada: sessão válida (senão, entrada), aceite dos termos vigentes (senão, só a tela de aceite) e a casca com o
 * menu filtrado pelas permissões do Perfix (`PermissionsProvider` para o `usePermissions`/`Can` das telas).
 */
export default async function AppLayout({ children }: { children: ReactNode }) {
    const auth = await requirePageAuth()
    if (await isTermsAcceptancePending(auth.user.aceiteTermosVersao)) return <TermsAcceptanceScreen />
    const permissions = permissionList(auth)
    const theme = await getThemeState()
    return (
        <AppPermissionsProvider permissions={permissions} roles={auth.roles}>
            <AppRealtime />
            <AppLayoutShell userName={auth.user.nome} permissions={permissions} iconUrl={themeAssetUrl("icone", theme.versions)} version={process.env.APP_VERSION}>
                {children}
            </AppLayoutShell>
        </AppPermissionsProvider>
    )
}
