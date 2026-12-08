import { SIDEBAR_PANEL_ROW, SIDEBAR_PANEL_ROW_ACTION, SIDEBAR_PANEL_ROW_LINK } from "@/features/layout/components/sidebar/sidebar-styles"

/** Classes da linha do submenu de Integrações na sidebar (as mesmas do submenu de Agentes), compartilhadas com o skeleton. */
export const INTEGRATIONS_NAV_ROW = SIDEBAR_PANEL_ROW
/** Link da linha: ocupa tudo menos os botões de ação. */
export const INTEGRATIONS_NAV_LINK = SIDEBAR_PANEL_ROW_LINK
/** Bolinha de status (mesma caixa do `IntegrationStatusDot`). */
export const INTEGRATIONS_NAV_DOT = "h-3 w-3 shrink-0 rounded-full"
/** Botão de ação compacto (`TableAction size="sm"`). */
export const INTEGRATIONS_NAV_ACTION = SIDEBAR_PANEL_ROW_ACTION
/** Largura do painel. */
export const INTEGRATIONS_NAV_PANEL_WIDTH = "w-72"
/** Linhas do skeleton enquanto a lista carrega. */
export const INTEGRATIONS_NAV_SKELETON_ROWS = 5
