import { ChefHat, Home, Plug, Refrigerator, ScrollText, Settings, ShieldCheck, Users } from "lucide-react"
import { isNavGroup, type NavEntryDef, type NavBadgeKey, type NavGroupDef, type NavItemDef, type NavSectionDef } from "./types"

/**
 * Navegação do app: itens simples, grupos que abrem um painel à direita (Administração) e Integrações, item que navega
 * no clique e abre o submenu das integrações no hover (`panel`). `requires`: permissão do Perfix para ver o item
 * (o servidor confere de novo na página e na API).
 */
export const APP_NAV: readonly NavSectionDef[] = [
    {
        id: "inicio",
        items: [
            { href: "/inicio", label: "Início", title: "Início", icon: Home },
            { href: "/minha-despensa", label: "Minha despensa", title: "Minha despensa", icon: Refrigerator, requires: "pantry.use" },
            { href: "/receitas", label: "Receitas", title: "Receitas", icon: ChefHat, requires: "recipes.use" },
            { href: "/integracoes", label: "Integrações", title: "Integrações", icon: Plug, panel: "integrations", requires: "integrations.view" },
            {
                kind: "group",
                id: "administracao",
                label: "Administração",
                icon: Settings,
                items: [
                    { href: "/administracao/usuarios", label: "Usuários", title: "Usuários", icon: Users, requires: "users.view" },
                    { href: "/administracao/perfis", label: "Perfis de acesso", title: "Perfis de acesso", icon: ShieldCheck, requires: "roles.view" },
                    { href: "/administracao/auditoria", label: "Auditoria", title: "Auditoria", icon: ScrollText, requires: "audit.view" },
                ],
            },
        ],
    },
]

export const HOME_HREF = "/inicio"

/** Telas cujas sub-rotas não trocam a página inteira (a transição anima só o trecho que mudou). */
export const PERSISTENT_PAGE_HREFS: readonly string[] = []

/** Telas com espaçamento horizontal igual ao vertical também no desktop. */
export const EVEN_PADDING_PAGE_HREFS: readonly string[] = []

const allowed = (item: NavItemDef, permissions: readonly string[]) => !item.requires || permissions.includes("*") || permissions.includes(item.requires)

/** Menu só com o que as permissões alcançam (grupo vazio some). */
export function visibleNav(permissions: readonly string[], sections: readonly NavSectionDef[] = APP_NAV): NavSectionDef[] {
    return sections.map((section) => ({
        ...section,
        items: section.items.flatMap((entry): NavEntryDef[] => {
            if (!isNavGroup(entry)) return allowed(entry, permissions) ? [entry] : []
            const items = entry.items.filter((item) => allowed(item, permissions))
            return items.length ? [{ ...entry, items }] : []
        }),
    }))
}

/** Todos os itens navegáveis, inclusive os de dentro dos grupos (na ordem do menu). */
export function flattenNav(sections: readonly NavSectionDef[]): readonly NavItemDef[] {
    return sections.flatMap((section) => section.items.flatMap((entry) => (isNavGroup(entry) ? entry.items : [entry])))
}

/** O grupo contém o item ativo (o gatilho do grupo fica marcado como ativo). */
export function navGroupActive(group: NavGroupDef, activeHref: string | null): boolean {
    return activeHref !== null && group.items.some((item) => item.href === activeHref)
}

export const APP_NAV_ITEMS: readonly NavItemDef[] = flattenNav(APP_NAV)

const badgeNumber = new Intl.NumberFormat("pt-BR")

/** Texto visível do contador: número em pt-BR, acima de `max` mostra "99+". */
export function formatBadge(count: number, max = 99): string {
    return count > max ? `${badgeNumber.format(max)}+` : badgeNumber.format(count)
}

/** Texto do contador para leitor de tela ("3 tarefas", não só "3"). */
export function badgeLabel(key: NavBadgeKey, count: number): string {
    const n = badgeNumber.format(count)
    switch (key) {
        case "itens":
            return count === 1 ? `${n} item` : `${n} itens`
    }
}

export function isActiveHref(pathname: string, href: string): boolean {
    return pathname === href || pathname.startsWith(`${href}/`)
}

/**
 * Chave da transição de página da casca: caminhos sob um dos `persistentHrefs` contam como a mesma
 * tela (o prefixo), então navegar entre sub-rotas dela não anima nem remonta a página inteira — só o
 * trecho que mudou anima por conta própria. Fora deles, cada caminho é uma tela.
 */
export function pageTransitionKey(pathname: string, persistentHrefs: readonly string[]): string {
    return persistentHrefs.find((href) => isActiveHref(pathname, href)) ?? pathname
}

/**
 * Item ativo do menu: o de `href` mais específico que casa com o caminho (em `/tarefas/horas`
 * fica ativo "Horas agênticas", não "Tarefas"; em `/tarefas/123`, "Tarefas").
 */
export function activeNavHref(pathname: string, items: readonly NavItemDef[]): string | null {
    let best: string | null = null
    for (const item of items) if (isActiveHref(pathname, item.href) && (!best || item.href.length > best.length)) best = item.href
    return best
}
