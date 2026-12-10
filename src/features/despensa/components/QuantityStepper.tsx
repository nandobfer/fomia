"use client"

import { Minus, Plus } from "lucide-react"
import { PRESS_FEEDBACK_CLASS } from "@/components/motion/presets"
import { usePulse } from "@/components/motion/useShake"
import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"
import { stepQuantity } from "../units"
import { DecimalInput } from "./DecimalInput"

interface QuantityStepperProps {
    id: string
    value: number | null
    /** O que se conta (ex.: "caixas"), usado nos rótulos dos botões. */
    label: string
    disabled?: boolean
    invalid?: boolean
    onChange: (value: number | null) => void
}

/**
 * − / campo decimal / +: o passo é de 1 embalagem e o − para em 0; o campo aceita qualquer valor. Cada passo pulsa o
 * campo (o valor muda na hora; o pulso não espera nada) e os botões afundam ao toque.
 */
export function QuantityStepper({ id, value, label, disabled, invalid, onChange }: QuantityStepperProps) {
    const current = value ?? 0
    const [fieldRef, pulseField] = usePulse()
    const step = (direction: 1 | -1) => {
        onChange(stepQuantity(current, direction))
        pulseField()
    }
    return (
        <div className="flex min-w-0 items-center gap-2">
            <Button type="button" variant="outline" size="icon" className={cn("h-11 w-11 shrink-0", PRESS_FEEDBACK_CLASS)} disabled={disabled || current <= 0} aria-label={`Diminuir (${label})`} onClick={() => step(-1)}>
                <Minus className="h-5 w-5" aria-hidden />
            </Button>
            <div ref={fieldRef} className="flex min-w-0 flex-1">
                <DecimalInput id={id} value={value} disabled={disabled} aria-invalid={invalid} className="h-11 min-w-0 flex-1 text-center text-base" onValueChange={onChange} />
            </div>
            <Button type="button" variant="outline" size="icon" className={cn("h-11 w-11 shrink-0", PRESS_FEEDBACK_CLASS)} disabled={disabled} aria-label={`Aumentar (${label})`} onClick={() => step(1)}>
                <Plus className="h-5 w-5" aria-hidden />
            </Button>
        </div>
    )
}
