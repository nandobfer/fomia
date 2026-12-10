"use client"

import * as AccordionPrimitive from "@radix-ui/react-accordion"
import { AnimatePresence, motion, useIsPresent } from "framer-motion"
import { ChevronDown } from "lucide-react"
import { TextSwap } from "@/components/motion/PresenceSwap"
import { listItem } from "@/components/motion/presets"
import { AccordionItem } from "@/components/ui/accordion"
import type { PantryGroup as PantryGroupData } from "../grouping"
import { cn } from "@/lib/utils"
import type { PantryItemDto } from "../types"
import { PantryItemRow } from "./PantryItemRow"

/** Itens do grupo: uma coluna no celular e no tablet, duas a partir de `lg`. */
export const PANTRY_GROUP_GRID = "grid grid-cols-1 gap-1 lg:grid-cols-[repeat(2,minmax(0,1fr))] lg:gap-2"

/**
 * Abrir e fechar o grupo só animam com `motion-safe`: com movimento reduzido, a altura troca na hora e a seta não gira.
 * (O `AccordionContent` compartilhado anima sempre; por isso o grupo compõe os primitivos do Radix.)
 */
export const PANTRY_GROUP_CONTENT_CLASS = "overflow-hidden text-sm motion-safe:data-[state=closed]:animate-accordion-up motion-safe:data-[state=open]:animate-accordion-down"
export const PANTRY_GROUP_CHEVRON_CLASS = "h-4 w-4 shrink-0 motion-safe:transition-transform motion-safe:duration-200"

/**
 * Linha da lista dentro do `AnimatePresence`. Saindo do resultado (busca, filtro, remoção), continua só para a
 * animação: `inert` (sem foco nem leitor de tela), sem toques e com o botão desativado, para não abrir o painel de um
 * item que já não está na lista.
 */
function PantryItemListItem({ item, onOpenItem }: { item: PantryItemDto; onOpenItem: (item: PantryItemDto, trigger: HTMLElement) => void }) {
    const present = useIsPresent()
    return (
        <motion.li className={cn("min-w-0", !present && "pointer-events-none")} inert={!present} data-exiting={!present || undefined} variants={listItem} initial="hidden" animate="visible" exit="exit">
            <PantryItemRow item={item} inactive={!present} onOpen={(trigger) => onOpenItem(item, trigger)} />
        </motion.li>
    )
}

/**
 * Grupo recolhível da lista ("Grãos · 4"). O conteúdo de um grupo fechado não é montado. Itens que entram ou saem
 * (salvar, remover, busca e filtro) animam com `listItem`; o contador troca com `TextSwap`.
 */
export function PantryGroup({ group, onOpenItem }: { group: PantryGroupData; onOpenItem: (item: PantryItemDto, trigger: HTMLElement) => void }) {
    return (
        <AccordionItem value={group.key} className="border-b-0">
            <AccordionPrimitive.Header className="flex">
                <AccordionPrimitive.Trigger className="flex min-h-11 flex-1 items-center justify-between gap-2 py-2 text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring [&[data-state=open]>svg]:rotate-180">
                    <span className="min-w-0 truncate">
                        {group.label}{" "}
                        <span className="font-normal text-muted-foreground">
                            · <TextSwap value={group.items.length} />
                        </span>
                    </span>
                    <ChevronDown className={PANTRY_GROUP_CHEVRON_CLASS} aria-hidden />
                </AccordionPrimitive.Trigger>
            </AccordionPrimitive.Header>
            <AccordionPrimitive.Content className={PANTRY_GROUP_CONTENT_CLASS}>
                <ul className={`${PANTRY_GROUP_GRID} pb-3`}>
                    <AnimatePresence initial={false}>
                        {group.items.map((item) => (
                            <PantryItemListItem key={item.id} item={item} onOpenItem={onOpenItem} />
                        ))}
                    </AnimatePresence>
                </ul>
            </AccordionPrimitive.Content>
        </AccordionItem>
    )
}
