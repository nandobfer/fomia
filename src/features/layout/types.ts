import type { LucideIcon } from "lucide-react"

/** Contadores que um item do menu pode exibir (acrescente a chave e o texto em `badgeLabel`). */
export type NavBadgeKey = "itens"

/**
 * Painéis de hover que um item do menu pode abrir (o conteúdo vem de fora do layout, por
 * `AppSidebar.itemPanels`). `integrations`: submenu das integrações.
 */
export type NavPanelKey = "integrations"

/** Item de navegação. */
export interface NavItemDef {
    label: string
    /** Título exibido no cabeçalho da página. */
    title: string
    href: string
    icon: LucideIcon
    badge?: NavBadgeKey
    /** O item também abre um painel ao passar o mouse (o clique continua navegando para `href`). */
    panel?: NavPanelKey
    /**
     * Atalho de configurações ao lado do item no painel do grupo (botão com engrenagem):
     * destino (ex.: a aba do agente em `/integracoes/ia`) e nome acessível do botão.
     */
    settings?: { href: string; label: string }
    /** Permissão do Perfix exigida para ver o item (`src/lib/permissions/catalog.ts`). */
    requires?: string
}

/**
 * Grupo do menu: um único item na barra (ícone + nome) que abre, ao passar o mouse, tocar ou
 * pelo teclado, um painel à direita (fora da barra) com os itens do grupo.
 */
export interface NavGroupDef {
    kind: "group"
    /** Identificador estável do grupo. */
    id: string
    label: string
    icon: LucideIcon
    items: readonly NavItemDef[]
}

/** Entrada do menu: item simples ou grupo. */
export type NavEntryDef = NavItemDef | NavGroupDef

export function isNavGroup(entry: NavEntryDef): entry is NavGroupDef {
    return "kind" in entry && entry.kind === "group"
}

/**
 * Seção do menu: título em caixa-alta, até 7 itens, recolhível.
 * Sem `label`, os itens ficam soltos no topo (sem título nem recolhimento).
 */
export interface NavSectionDef {
    /** Identificador estável (chave da preferência aberta/fechada salva no navegador). */
    id: string
    label?: string
    items: readonly NavEntryDef[]
}

/** Props do componente que renderiza um item com painel (`AppSidebar.itemPanels`); renderiza o próprio `<li>`. */
export interface SidebarPanelItemProps {
    item: NavItemDef
    active: boolean
    reduceMotion: boolean
    onNavigate?: () => void
}

export type NavBadges = Partial<Record<NavBadgeKey, number>>
