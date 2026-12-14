"use client"

import { Minus, Plus } from "lucide-react"
import { TextSwap } from "@/components/motion/PresenceSwap"
import { PRESS_FEEDBACK_CLASS } from "@/components/motion/presets"
import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"
import { RECIPE_SERVINGS_MAX, RECIPE_SERVINGS_MIN } from "../constants"
import { formatServings } from "../format"

/** Porções de 1 a 12 com − / + de 44 px. */
export function ServingsStepper({ value, onChange, disabled }: { value: number; onChange: (next: number) => void; disabled?: boolean }) {
    const button = cn("h-11 w-11 rounded-full md:h-9 md:w-9", PRESS_FEEDBACK_CLASS)
    return (
        <div role="group" aria-label="Porções" className="flex items-center gap-3">
            <Button type="button" variant="outline" size="icon" className={button} aria-label="Menos uma porção" disabled={disabled || value <= RECIPE_SERVINGS_MIN} onClick={() => onChange(Math.max(RECIPE_SERVINGS_MIN, value - 1))}>
                <Minus aria-hidden />
            </Button>
            <span className="min-w-24 text-center text-sm font-semibold tabular-nums" aria-live="polite">
                <TextSwap value={formatServings(value)} />
            </span>
            <Button type="button" variant="outline" size="icon" className={button} aria-label="Mais uma porção" disabled={disabled || value >= RECIPE_SERVINGS_MAX} onClick={() => onChange(Math.min(RECIPE_SERVINGS_MAX, value + 1))}>
                <Plus aria-hidden />
            </Button>
        </div>
    )
}
