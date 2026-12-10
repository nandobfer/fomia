"use client"

import { AnimatePresence, motion } from "framer-motion"
import { PRESS_FEEDBACK_CLASS, popIn } from "@/components/motion/presets"
import { cn } from "@/lib/utils"

interface CategoryChipsProps {
    categories: readonly string[]
    selected: readonly string[]
    onChange: (next: string[]) => void
}

const CHIP_CLASS = cn("inline-flex h-11 shrink-0 items-center rounded-full border px-4 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring md:h-9", PRESS_FEEDBACK_CLASS)

/**
 * Filtro por categorias em faixa horizontal rolável, com seleção múltipla; "Todas" limpa a seleção. Sem categorias,
 * nada aparece. `min-w-0` mantém a rolagem dentro da faixa (a página não rola na horizontal). A seleção troca de cor
 * com transição, o toque afunda o chip e categorias novas ou removidas entram/saem com `popIn`.
 */
export function CategoryChips({ categories, selected, onChange }: CategoryChipsProps) {
    if (categories.length === 0) return null
    const chip = (active: boolean) => cn(CHIP_CLASS, active ? "border-primary bg-primary text-primary-foreground" : "bg-background hover:bg-accent")
    const toggle = (value: string) => onChange(selected.includes(value) ? selected.filter((item) => item !== value) : [...selected, value])
    return (
        <div role="group" aria-label="Filtrar por categorias" className="-mx-4 min-w-0 overflow-x-auto px-4 [scrollbar-width:none] md:mx-0 md:px-0">
            <div className="flex w-max gap-2 py-1">
                <button type="button" className={chip(selected.length === 0)} aria-pressed={selected.length === 0} onClick={() => onChange([])}>
                    Todas
                </button>
                <AnimatePresence initial={false}>
                    {categories.map((value) => (
                        <motion.button key={value} type="button" className={chip(selected.includes(value))} aria-pressed={selected.includes(value)} onClick={() => toggle(value)} variants={popIn} initial="hidden" animate="visible" exit="exit">
                            {value}
                        </motion.button>
                    ))}
                </AnimatePresence>
            </div>
        </div>
    )
}
