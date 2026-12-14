"use client"

import { useId } from "react"
import { TextSwap } from "@/components/motion/PresenceSwap"
import { Slider } from "@/components/ui/slider"
import { PANTRY_USAGE_LABELS, type PantryUsageLevel } from "../constants"

/**
 * Slider de 5 posições "quanto da despensa": o rótulo da posição atual em destaque e os dos extremos pequenos abaixo
 * do trilho (cinco rótulos longos não cabem no celular).
 */
/** A raiz do Radix (trilho + polegar, quem recebe o toque) com 44 px de altura no celular; o visual não muda. */
export const PANTRY_USAGE_SLIDER_HIT_CLASS = "[&>[data-orientation]]:h-11 md:[&>[data-orientation]]:h-8"

export function PantryUsageSlider({ value, onChange, disabled }: { value: PantryUsageLevel; onChange: (next: PantryUsageLevel) => void; disabled?: boolean }) {
    const id = useId()
    return (
        <div className="flex flex-col gap-2">
            <div className="flex flex-col gap-0.5">
                <span id={`${id}-label`} className="text-sm font-medium">
                    Quanto usar da despensa
                </span>
                <span className="text-sm font-semibold text-primary" aria-hidden>
                    <TextSwap value={PANTRY_USAGE_LABELS[value]} />
                </span>
            </div>
            <div className="px-2">
                <Slider
                    className={PANTRY_USAGE_SLIDER_HIT_CLASS}
                    id={id}
                    aria-labelledby={`${id}-label`}
                    min={1}
                    max={5}
                    step={1}
                    value={value}
                    disabled={disabled}
                    formatValue={(position) => PANTRY_USAGE_LABELS[position as PantryUsageLevel]}
                    onChange={(position) => onChange(Math.min(5, Math.max(1, Math.round(position))) as PantryUsageLevel)}
                />
            </div>
            <div className="flex justify-between gap-4 text-xs text-muted-foreground">
                <span>{PANTRY_USAGE_LABELS[1]}</span>
                <span className="text-right">{PANTRY_USAGE_LABELS[5]}</span>
            </div>
        </div>
    )
}
