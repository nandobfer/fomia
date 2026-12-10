"use client"

import { AnimatePresence, motion } from "framer-motion"
import { ChevronRight } from "lucide-react"
import { TextSwap } from "@/components/motion/PresenceSwap"
import { PRESS_FEEDBACK_CLASS, popIn } from "@/components/motion/presets"
import { Badge } from "@/components/ui/badge"
import { cn } from "@/lib/utils"
import { PANTRY_MESSAGES } from "../constants"
import type { PantryItemDto } from "../types"
import { formatPackaging } from "../units"
import { PantryItemThumbnail } from "./PantryItemThumbnail"

/**
 * Linha da lista: o item inteiro é o alvo de toque (abre o painel do item); "Em falta" fica esmaecido. A quantidade
 * ajustada troca com `TextSwap` e o selo "Em falta" entra/sai com `popIn`.
 */
export function PantryItemRow({ item, inactive = false, onOpen }: { item: PantryItemDto; /** Linha saindo da lista: não abre o painel. */ inactive?: boolean; onOpen: (trigger: HTMLElement) => void }) {
    const outOfStock = item.quantidade === 0
    return (
        <button
            type="button"
            disabled={inactive}
            onClick={(event) => onOpen(event.currentTarget)}
            aria-label={`Abrir ${item.nome}`}
            data-out-of-stock={outOfStock || undefined}
            className={cn(
                "flex min-h-11 w-full min-w-0 items-center gap-3 rounded-lg px-2 py-2 text-left transition-colors hover:bg-accent/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring lg:border lg:bg-card lg:p-3",
                PRESS_FEEDBACK_CLASS,
                outOfStock && "opacity-60",
            )}
        >
            <PantryItemThumbnail item={item} />
            <span className="flex min-w-0 flex-1 flex-col">
                <span className="flex min-w-0 items-center gap-2">
                    <span className="min-w-0 truncate font-medium">{item.nome}</span>
                    <AnimatePresence initial={false}>
                        {outOfStock && (
                            <motion.span key="em-falta" className="inline-flex shrink-0" variants={popIn} initial="hidden" animate="visible" exit="exit">
                                <Badge variant="destructive">{PANTRY_MESSAGES.outOfStock}</Badge>
                            </motion.span>
                        )}
                    </AnimatePresence>
                </span>
                <span className="truncate text-sm text-muted-foreground">
                    <TextSwap value={`${formatPackaging(item)}${item.marca ? ` · ${item.marca}` : ""}`} />
                </span>
            </span>
            <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
        </button>
    )
}
