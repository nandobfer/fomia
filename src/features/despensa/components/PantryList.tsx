"use client"

import { useMemo, useRef, useState } from "react"
import { Package, Refrigerator } from "lucide-react"
import { AnimatePresence } from "framer-motion"
import { useQueryClient } from "@tanstack/react-query"
import { CollapseItem } from "@/components/motion/Collapse"
import { PresenceSwap, TextSwap } from "@/components/motion/PresenceSwap"
import { Accordion } from "@/components/ui/accordion"
import { Skeleton } from "@/components/ui/skeleton"
import { SearchInput } from "@/components/list/SearchInput"
import { EmptyState } from "@/components/feedback/EmptyState"
import { ErrorState } from "@/components/feedback/ErrorState"
import { CONTENT_BLEED_X } from "@/features/layout/content-padding"
import { useDebouncedSearch } from "@/hooks/useDebouncedSearch"
import { cn } from "@/lib/utils"
import { groupPantryItems } from "../grouping"
import { latestPantryItem, newerPantryItem, usePantryCategories, usePantryItems } from "../hooks/usePantry"
import type { PantryItemDto } from "../types"
import { CategoryChips } from "./CategoryChips"
import { PantryGroup } from "./PantryGroup"
import { PantryItemSheet } from "./PantryItemSheet"

const ALL = { busca: "", categorias: [] }

/**
 * Busca e chips presos ao topo da área que rola. No celular e no tablet o cabeçalho da casca fica POR CIMA dessa área,
 * com altura fixa (`MOBILE_HEADER_OFFSET_CLASS` = `pt-16`, 64 px): `top-16` deixa a barra logo abaixo dele. A partir de
 * `lg` (1024 px, `BREAKPOINTS.desktop`) não há cabeçalho e ela encosta no topo. Se o cabeçalho mudar de altura, mude
 * o deslocamento junto.
 */
export const PANTRY_STICKY_CLASS = cn("sticky top-16 z-10 border-b bg-background/95 py-2 backdrop-blur supports-[backdrop-filter]:bg-background/80 lg:top-0", CONTENT_BLEED_X)

const plural = (count: number) => `${count} ${count === 1 ? "item" : "itens"}`

/** Lista da Minha despensa: grupos por categoria (recolhíveis), busca fixa, chips de categoria e o painel do item. */
export function PantryList() {
    const [busca, setBusca] = useState("")
    const [categorias, setCategorias] = useState<string[]>([])
    const [searchText, setSearchText] = useDebouncedSearch(busca, setBusca, 300)
    const items = usePantryItems({ busca, categorias })
    const all = usePantryItems(ALL)
    const categories = usePantryCategories()
    const filtered = busca.trim().length > 0 || categorias.length > 0
    const filterKey = `${busca.trim()}|${[...categorias].sort().join("|")}`
    const groups = useMemo(() => groupPantryItems(items.data ?? []), [items.data])
    /**
     * Grupos fechados pela pessoa (só nesta tela). Com busca ou filtro, todos abrem: o que ela fechar com o filtro ativo
     * vale só até o filtro efetivo mudar (aplicar, trocar, limpar ou reaplicar o mesmo zera).
     */
    const [closed, setClosed] = useState<ReadonlySet<string>>(new Set())
    const [closedFiltered, setClosedFiltered] = useState<ReadonlySet<string>>(new Set())
    const [seenFilterKey, setSeenFilterKey] = useState(filterKey)
    if (seenFilterKey !== filterKey) {
        setSeenFilterKey(filterKey)
        setClosedFiltered(new Set())
    }
    const hidden = filtered ? closedFiltered : closed
    const openGroups = groups.map((group) => group.key).filter((key) => !hidden.has(key))
    const setOpenGroups = (open: string[]) => {
        const next = new Set(groups.map((group) => group.key).filter((key) => !open.includes(key)))
        if (filtered) setClosedFiltered(next)
        else setClosed(next)
    }
    /**
     * Foco ao fechar o painel: a linha que o abriu (guardada no clique, sem depender de o navegador tê-la focado) ou,
     * se o item saiu da despensa, o título "Itens" (a linha ainda pode estar na página até a lista ser relida).
     */
    const headingRef = useRef<HTMLHeadingElement>(null)
    const focusAfterPanel = useRef<{ opener: HTMLElement | null; removed: boolean }>({ opener: null, removed: false })
    const returnFocus = () => {
        const { opener, removed } = focusAfterPanel.current
        return !removed && opener?.isConnected ? opener : headingRef.current
    }
    /** Item do painel; `session` sobe a cada abertura (painel novo: fechar sem salvar descarta a mudança). */
    const [panel, setPanel] = useState<{ item: PantryItemDto; open: boolean; session: number } | null>(null)
    const queryClient = useQueryClient()
    /** A linha pode ser provisória (filtro novo carregando): o painel abre com a cópia mais recente do item no cache. */
    const openItem = (item: PantryItemDto, trigger: HTMLElement) => {
        focusAfterPanel.current = { opener: trigger, removed: false }
        const latest = latestPantryItem(queryClient, item)
        setPanel((current) => ({ item: latest, open: true, session: (current?.session ?? 0) + 1 }))
    }
    const total = all.data?.length
    const listState = items.isPending ? "carregando" : items.isError ? "erro" : items.data.length === 0 ? (filtered ? "vazio-filtro" : "vazio") : "lista"

    return (
        <section aria-labelledby="despensa-itens" className="flex flex-col">
            <div className={PANTRY_STICKY_CLASS}>
                <div className="flex items-baseline justify-between gap-2 pb-2">
                    <h2 id="despensa-itens" ref={headingRef} tabIndex={-1} className="text-base font-semibold outline-none">
                        Itens
                    </h2>
                    {total !== undefined && (
                        <span className="text-sm text-muted-foreground">
                            <TextSwap value={plural(total)} />
                        </span>
                    )}
                </div>
                <div className="flex min-w-0 flex-col gap-2">
                    <SearchInput value={searchText} onChange={setSearchText} placeholder="Buscar por nome" label="Buscar na despensa" className="[&_input]:h-11 md:[&_input]:h-9" />
                    <CategoryChips categories={categories.data ?? []} selected={categorias} onChange={setCategorias} />
                </div>
            </div>
            {/* Busca/filtro novos: o resultado anterior fica esmaecido (`isPlaceholderData`) até o novo chegar. */}
            <PresenceSwap swapKey={listState} className="pt-2">
                <div data-testid="pantry-results" aria-busy={items.isPlaceholderData || undefined} className={cn("motion-safe:transition-opacity motion-safe:duration-200", items.isPlaceholderData && "opacity-60")}>
                    {items.isPending ? (
                        <div className="flex flex-col gap-4" aria-label="Carregando a despensa">
                            {Array.from({ length: 2 }, (_, group) => (
                                <div key={group} className="flex flex-col gap-2">
                                    <Skeleton className="h-5 w-32" />
                                    {Array.from({ length: 3 }, (_, row) => (
                                        <div key={row} className="flex items-center gap-3 px-2 py-2">
                                            <Skeleton className="h-12 w-12 shrink-0" />
                                            <div className="flex flex-1 flex-col gap-2">
                                                <Skeleton className="h-4 w-2/3" />
                                                <Skeleton className="h-3 w-1/3" />
                                            </div>
                                        </div>
                                    ))}
                                </div>
                            ))}
                        </div>
                    ) : items.isError ? (
                        <ErrorState title="Não foi possível carregar a sua despensa" onRetry={() => void items.refetch()} />
                    ) : items.data.length === 0 ? (
                        filtered ? (
                            <EmptyState icon={Package} title="Nenhum item encontrado" description="Mude a busca ou as categorias escolhidas." />
                        ) : (
                            <EmptyState icon={Refrigerator} title="Sua despensa está vazia" description="Faça o primeiro envio acima: descreva os itens ou fotografe as embalagens e a nota fiscal." />
                        )
                    ) : (
                        <Accordion type="multiple" value={openGroups} onValueChange={setOpenGroups} className="flex flex-col">
                            <AnimatePresence initial={false}>
                                {groups.map((group) => (
                                    <CollapseItem key={group.key}>
                                        <PantryGroup group={group} onOpenItem={openItem} />
                                    </CollapseItem>
                                ))}
                            </AnimatePresence>
                        </Accordion>
                    )}
                </div>
            </PresenceSwap>
            {panel && <PantryItemSheet key={panel.session} item={panel.item} open={panel.open} returnFocus={returnFocus} onRemoved={() => (focusAfterPanel.current = { ...focusAfterPanel.current, removed: true })} onClose={() => setPanel((current) => current && { ...current, open: false })} onItemChange={(next) => setPanel((current) => (current && current.item.id === next.id ? { ...current, item: newerPantryItem(current.item, next) } : current))} />}
        </section>
    )
}
