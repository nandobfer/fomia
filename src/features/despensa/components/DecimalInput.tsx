"use client"

import { useState, type ComponentProps } from "react"
import { Input } from "@/components/ui/input"

/** Texto digitado → número (aceita vírgula). Vazio ou inválido = `null`. */
export function parseDecimal(text: string): number | null {
    const clean = text.trim().replace(/\s/g, "").replace(",", ".")
    if (!clean) return null
    const value = Number(clean)
    return Number.isFinite(value) ? value : null
}

const format = (value: number | null) => (value === null ? "" : String(value).replace(".", ","))

interface DecimalInputProps extends Omit<ComponentProps<typeof Input>, "value" | "onChange" | "type"> {
    value: number | null
    onValueChange: (value: number | null) => void
}

/** Número com decimais em pt-BR ("0,5"). Guarda o texto enquanto a pessoa digita e avisa o número a cada mudança. */
export function DecimalInput({ value, onValueChange, ...props }: DecimalInputProps) {
    const [text, setText] = useState(format(value))
    const [last, setLast] = useState(value)
    if (last !== value) {
        setLast(value)
        if (parseDecimal(text) !== value) setText(format(value))
    }
    return (
        <Input
            {...props}
            type="text"
            inputMode="decimal"
            value={text}
            onChange={(event) => {
                setText(event.target.value)
                const next = parseDecimal(event.target.value)
                setLast(next)
                onValueChange(next)
            }}
        />
    )
}
