"use client"

import { PRESS_FEEDBACK_CLASS } from "@/components/motion/presets"
import { cn } from "@/lib/utils"

export const CHOICE_CHIP_CLASS = cn("inline-flex h-11 shrink-0 items-center rounded-full border px-4 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50 md:h-9", PRESS_FEEDBACK_CLASS)
export const choiceChipClass = (active: boolean) => cn(CHOICE_CHIP_CLASS, active ? "border-primary bg-primary text-primary-foreground" : "bg-background hover:bg-accent")

interface ChoiceChipsProps<T extends string> {
    label: string
    options: readonly { value: T; label: string }[]
    /** Seleção múltipla (`string[]`) ou única (`string`). */
    selected: readonly T[]
    onToggle: (value: T) => void
    disabled?: boolean
    /** Faixa que rola na horizontal (filtros) ou chips que quebram linha (pedido). */
    scroll?: boolean
}

/** Chips de escolha (44 px no celular, `aria-pressed`), em faixa rolável ou quebrando linha. */
export function ChoiceChips<T extends string>({ label, options, selected, onToggle, disabled, scroll }: ChoiceChipsProps<T>) {
    if (options.length === 0) return null
    const chips = options.map((option) => (
        <button key={option.value} type="button" className={choiceChipClass(selected.includes(option.value))} aria-pressed={selected.includes(option.value)} disabled={disabled} onClick={() => onToggle(option.value)}>
            {option.label}
        </button>
    ))
    return scroll ? (
        <div role="group" aria-label={label} className="-mx-4 min-w-0 overflow-x-auto px-4 [scrollbar-width:none] md:mx-0 md:px-0">
            <div className="flex w-max gap-2 py-1">{chips}</div>
        </div>
    ) : (
        <div role="group" aria-label={label} className="flex flex-wrap gap-2">
            {chips}
        </div>
    )
}
