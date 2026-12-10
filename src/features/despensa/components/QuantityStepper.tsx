"use client"

import { Minus, Plus } from "lucide-react"
import { Button } from "@/components/ui/button"
import { stepQuantity } from "../units"
import { DecimalInput } from "./DecimalInput"

interface QuantityStepperProps {
    id: string
    value: number | null
    /** O que se conta (ex.: "caixas"), usado nos rótulos dos botões. */
    label: string
    disabled?: boolean
    invalid?: boolean
    /** Menor valor do − (padrão 0; o escaneador usa 1). */
    min?: number
    onChange: (value: number | null) => void
}

/** − / campo decimal / +: o passo é de 1 embalagem e o − para em `min` (0); o campo aceita qualquer valor. */
export function QuantityStepper({ id, value, label, disabled, invalid, min = 0, onChange }: QuantityStepperProps) {
    const current = value ?? min
    return (
        <div className="flex min-w-0 items-center gap-2">
            <Button type="button" variant="outline" size="icon" className="h-11 w-11 shrink-0" disabled={disabled || current <= min} aria-label={`Diminuir (${label})`} onClick={() => onChange(Math.max(min, stepQuantity(current, -1)))}>
                <Minus className="h-5 w-5" aria-hidden />
            </Button>
            <DecimalInput id={id} value={value} disabled={disabled} aria-invalid={invalid} className="h-11 min-w-0 flex-1 text-center text-base" onValueChange={onChange} />
            <Button type="button" variant="outline" size="icon" className="h-11 w-11 shrink-0" disabled={disabled} aria-label={`Aumentar (${label})`} onClick={() => onChange(stepQuantity(current, 1))}>
                <Plus className="h-5 w-5" aria-hidden />
            </Button>
        </div>
    )
}
