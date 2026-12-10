"use client"

import { Minus, Plus } from "lucide-react"
import { Button } from "@/components/ui/button"
import type { PantryUnit } from "../constants"
import { stepQuantity, unitLabel } from "../units"
import { DecimalInput } from "./DecimalInput"

interface QuantityStepperProps {
    id: string
    value: number | null
    unit: PantryUnit
    disabled?: boolean
    invalid?: boolean
    onChange: (value: number | null) => void
}

/** − / campo decimal / +: o passo depende da unidade e o − para em 0; o campo aceita qualquer valor. */
export function QuantityStepper({ id, value, unit, disabled, invalid, onChange }: QuantityStepperProps) {
    const current = value ?? 0
    const label = unitLabel(unit)
    return (
        <div className="flex min-w-0 items-center gap-2">
            <Button type="button" variant="outline" size="icon" className="h-11 w-11 shrink-0" disabled={disabled || current <= 0} aria-label={`Diminuir (${label})`} onClick={() => onChange(stepQuantity(current, unit, -1))}>
                <Minus className="h-5 w-5" aria-hidden />
            </Button>
            <DecimalInput id={id} value={value} disabled={disabled} aria-invalid={invalid} className="h-11 min-w-0 flex-1 text-center text-base" onValueChange={onChange} />
            <Button type="button" variant="outline" size="icon" className="h-11 w-11 shrink-0" disabled={disabled} aria-label={`Aumentar (${label})`} onClick={() => onChange(stepQuantity(current, unit, 1))}>
                <Plus className="h-5 w-5" aria-hidden />
            </Button>
        </div>
    )
}
