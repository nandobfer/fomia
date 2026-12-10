"use client"

import { AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion"
import type { PantryGroup as PantryGroupData } from "../grouping"
import type { PantryItemDto } from "../types"
import { PantryItemRow } from "./PantryItemRow"

/** Itens do grupo: uma coluna no celular e no tablet, duas a partir de `lg`. */
export const PANTRY_GROUP_GRID = "grid grid-cols-1 gap-1 lg:grid-cols-[repeat(2,minmax(0,1fr))] lg:gap-2"

/** Grupo recolhível da lista ("Grãos · 4"). O conteúdo de um grupo fechado não é montado. */
export function PantryGroup({ group, onOpenItem }: { group: PantryGroupData; onOpenItem: (item: PantryItemDto) => void }) {
    return (
        <AccordionItem value={group.key} className="border-b-0">
            <AccordionTrigger className="min-h-11 py-2 text-sm hover:no-underline">
                <span className="min-w-0 truncate">
                    {group.label} <span className="font-normal text-muted-foreground">· {group.items.length}</span>
                </span>
            </AccordionTrigger>
            <AccordionContent className="pb-3">
                <ul className={PANTRY_GROUP_GRID}>
                    {group.items.map((item) => (
                        <li key={item.id} className="min-w-0">
                            <PantryItemRow item={item} onOpen={() => onOpenItem(item)} />
                        </li>
                    ))}
                </ul>
            </AccordionContent>
        </AccordionItem>
    )
}
