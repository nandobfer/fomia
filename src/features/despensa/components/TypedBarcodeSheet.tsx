"use client"

import { useId, useRef, useState, type FormEvent } from "react"
import { Search } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { ResponsivePanel } from "@/components/ui/responsive-panel"
import { PANTRY_MESSAGES } from "../constants"
import { typedCode } from "../scanner/codes"

interface TypedBarcodeSheetProps {
    open: boolean
    onClose: () => void
    /** Código válido (só dígitos, 8 a 14): segue o mesmo fluxo de um código lido. */
    onSubmit: (codigo: string) => void
}

/**
 * "Digitar código": alternativa à câmera (permissão negada, sem câmera, sem HTTPS ou código ilegível). O campo recebe o
 * foco ao abrir; o botão de envio ("Buscar") tem nome diferente do gatilho ("Digitar código").
 */
export function TypedBarcodeSheet({ open, onClose, onSubmit }: TypedBarcodeSheetProps) {
    const id = useId()
    const input = useRef<HTMLInputElement>(null)
    const [value, setValue] = useState("")
    const [invalid, setInvalid] = useState(false)
    const submit = (event: FormEvent) => {
        event.preventDefault()
        const codigo = typedCode(value)
        if (!codigo) {
            setInvalid(true)
            input.current?.focus()
            return
        }
        setValue("")
        setInvalid(false)
        onSubmit(codigo)
    }
    return (
        <ResponsivePanel
            open={open}
            onOpenChange={(next) => !next && onClose()}
            mobile="sheet"
            title="Digitar código"
            initialFocus={input}
            footer={
                <Button type="submit" form={`${id}-form`} className="h-11 w-full sm:w-auto md:h-9">
                    <Search className="mr-1 h-4 w-4" aria-hidden />
                    Buscar
                </Button>
            }
        >
            <form id={`${id}-form`} className="flex flex-col gap-1.5" onSubmit={submit} noValidate>
                <Label htmlFor={`${id}-codigo`}>Código de barras</Label>
                <Input
                    ref={input}
                    id={`${id}-codigo`}
                    className="h-11 text-base md:h-9"
                    inputMode="numeric"
                    autoComplete="off"
                    maxLength={20}
                    value={value}
                    aria-invalid={invalid}
                    aria-describedby={`${id}-ajuda`}
                    onChange={(event) => {
                        setValue(event.target.value)
                        setInvalid(false)
                    }}
                />
                <p id={`${id}-ajuda`} className={invalid ? "text-xs text-destructive" : "text-xs text-muted-foreground"}>
                    {invalid ? PANTRY_MESSAGES.invalidBarcode : "Só os números, de 8 a 14 dígitos."}
                </p>
            </form>
        </ResponsivePanel>
    )
}
