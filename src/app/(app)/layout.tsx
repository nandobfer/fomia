import type { ReactNode } from "react"
import { themeAssetUrl } from "@/lib/theme/assets"
import { AppAreaGate } from "@/features/layout/components/AppAreaGate"
import { AppLayoutShell } from "@/features/layout/components/AppLayoutShell"
import { getThemeState } from "@/features/theme/server/state"

/**
 * Área logada: as guardas comuns (`AppAreaGate`: sessão, aceite dos termos, permissões e tempo real) e a casca com o
 * menu filtrado pelas permissões do Perfix.
 */
export default function AppLayout({ children }: { children: ReactNode }) {
    return (
        <AppAreaGate>
            {async ({ permissions, userName }) => {
                const theme = await getThemeState()
                return (
                    <AppLayoutShell userName={userName} permissions={permissions} iconUrl={themeAssetUrl("icone", theme.versions)} version={process.env.APP_VERSION}>
                        {children}
                    </AppLayoutShell>
                )
            }}
        </AppAreaGate>
    )
}
