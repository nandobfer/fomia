"use client"

import { useId } from "react"
import { ScanBarcode } from "lucide-react"
import { Label } from "@/components/ui/label"
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group"
import { cn } from "@/lib/utils"
import type { ReviewDraft } from "./ReviewItemEditor"

interface ScannedItemChoiceProps {
    codigo: string
    drafts: readonly ReviewDraft[]
    /** Ordem da tela (chaves). */
    order: readonly string[]
    value: string | null
    disabled?: boolean
    onChange: (chave: string) => void
}

/**
 * Conferência com produto escaneado e mais de um item: "Qual destes é o produto escaneado?". Até marcar, é uma pendência
 * que bloqueia o salvar. Cada opção tem 44 px no celular.
 */
export function ScannedItemChoice({ codigo, drafts, order, value, disabled, onChange }: ScannedItemChoiceProps) {
    const id = useId()
    const shown = order.flatMap((chave) => drafts.filter((draft) => draft.chave === chave))
    return (
        <fieldset className={cn("flex flex-col gap-2 rounded-lg border p-3", !value && "border-destructive bg-destructive/5")} data-testid="scanned-item-choice">
            <legend className="flex items-center gap-2 px-1 text-sm font-semibold">
                <ScanBarcode className="h-4 w-4 text-primary" aria-hidden />
                Qual destes é o produto escaneado ({codigo})?
            </legend>
            <RadioGroup value={value ?? ""} onValueChange={onChange} disabled={disabled} aria-label={`Produto escaneado (${codigo})`} className="gap-1">
                {shown.map((draft) => (
                    <div key={draft.chave} className="flex min-h-11 items-center gap-3 md:min-h-9">
                        <RadioGroupItem id={`${id}-${draft.chave}`} value={draft.chave} />
                        <Label htmlFor={`${id}-${draft.chave}`} className="flex min-h-11 flex-1 cursor-pointer items-center md:min-h-9">
                            {draft.nome.trim() || "Item sem nome"}
                        </Label>
                    </div>
                ))}
            </RadioGroup>
        </fieldset>
    )
}
