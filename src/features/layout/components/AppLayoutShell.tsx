"use client"

import type { ReactNode } from "react"
import { IntegrationsSidebarItem } from "@/features/integrations/components/sidebar/IntegrationsSidebarItem"
import { APP_DESCRIPTION, APP_NAME } from "@/lib/app"
import { AppShell } from "./AppShell"
import type { AppSidebarItemPanels } from "./AppSidebar"
import { PUBLIC_HOME_PATH } from "@/lib/auth/paths"
import { EVEN_PADDING_PAGE_HREFS, PERSISTENT_PAGE_HREFS, visibleNav } from "../navigation"

interface AppLayoutShellProps {
    userName: string
    /** Permissões efetivas do Perfix (`*` = todas): o menu esconde o que a conta não alcança. */
    permissions: readonly string[]
    iconUrl: string
    version?: string
    children: ReactNode
}

/** Submenu de Integrações no hover. */
const itemPanels: AppSidebarItemPanels = { integrations: IntegrationsSidebarItem }

/** Casca do app: marca, menu (filtrado pelas permissões) e a conta logada. */
export function AppLayoutShell({ userName, permissions, iconUrl, version, children }: AppLayoutShellProps) {
    return (
        <AppShell
            // O logo leva à página de apresentação (FOM-9, decisão do dono); "Voltar ao início" continua em `HOME_HREF`.
            brand={{ name: APP_NAME, subtitle: APP_DESCRIPTION, homeHref: PUBLIC_HOME_PATH, iconUrl }}
            sections={visibleNav(permissions)}
            navLabel="Menu principal"
            persistentHrefs={PERSISTENT_PAGE_HREFS}
            evenPaddingHrefs={EVEN_PADDING_PAGE_HREFS}
            ownerName={userName}
            version={version}
            sidebarItemPanels={itemPanels}
        >
            {children}
        </AppShell>
    )
}
