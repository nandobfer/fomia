"use client"

import { useRouter } from "next/navigation"
import type { LucideIcon } from "lucide-react"
import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"
import { navigateToIntegrationTab } from "@/features/integrations/tab-navigation"
import { SIDEBAR_FOCUS_RING, SIDEBAR_PANEL_ROW_ACTION } from "./sidebar-styles"

interface SidebarPanelRowActionProps {
    icon: LucideIcon
    /** Nome acessível e dica do botão (ex.: "Configurações do agente"). */
    label: string
    onClick: () => void
}

/**
 * Botão de ícone ao lado do link numa linha de painel do menu. `<button>` nativo, irmão do link (nunca dentro dele): ativa por Enter/Espaço e não
 * dispara a navegação do item.
 */
export function SidebarPanelRowAction({ icon: Icon, label, onClick }: SidebarPanelRowActionProps) {
    return (
        <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label={label}
            title={label}
            onClick={onClick}
            className={cn(SIDEBAR_PANEL_ROW_ACTION, "shrink-0 text-muted-foreground transition-colors hover:bg-sidebar-accent hover:text-foreground", SIDEBAR_FOCUS_RING)}
        >
            <Icon className="h-3.5 w-3.5" aria-hidden />
        </Button>
    )
}

interface SidebarPanelRowNavActionProps extends Omit<SidebarPanelRowActionProps, "onClick"> {
    href: string
    /** Antes de navegar (fecha o painel e, no celular, a gaveta). */
    onNavigate: () => void
}

/**
 * Botão de ícone da linha que navega para `href` (botão, não link: ativa também por Espaço). Destino
 * numa aba da central já aberta passa pela troca de aba protegida da lib (`navigateToIntegrationTab`).
 */
export function SidebarPanelRowNavAction({ href, onNavigate, ...props }: SidebarPanelRowNavActionProps) {
    const router = useRouter()
    return (
        <SidebarPanelRowAction
            {...props}
            onClick={() => {
                onNavigate()
                navigateToIntegrationTab(href, (next) => router.push(next))
            }}
        />
    )
}
