"use client"

import { useId, useState } from "react"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Label } from "@/components/ui/label"
import type { PantryItemDto } from "../types"
import { unitLabel } from "../units"
import { DecimalInput } from "./DecimalInput"

interface AdjustQuantityDialogProps {
    item: PantryItemDto | null
    pending: boolean
    onOpenChange: (open: boolean) => void
    onSave: (quantidade: number) => void
}

/** Ajuste da quantidade de um item salvo: decimais, zero (em falta) e nunca negativo. */
export function AdjustQuantityDialog({ item, pending, onOpenChange, onSave }: AdjustQuantityDialogProps) {
    return (
        <Dialog open={item !== null} onOpenChange={onOpenChange}>
            <DialogContent>{item && <AdjustQuantityForm key={item.id} item={item} pending={pending} onCancel={() => onOpenChange(false)} onSave={onSave} />}</DialogContent>
        </Dialog>
    )
}

function AdjustQuantityForm({ item, pending, onCancel, onSave }: { item: PantryItemDto; pending: boolean; onCancel: () => void; onSave: (quantidade: number) => void }) {
    const id = useId()
    const [value, setValue] = useState<number | null>(item.quantidade)
    const error = value === null ? "Informe a quantidade" : value < 0 ? "A quantidade não pode ser negativa" : null
    return (
        <>
            <DialogHeader>
                <DialogTitle>Ajustar quantidade</DialogTitle>
                <DialogDescription>{item.nome}. Com zero, o item continua na lista como &ldquo;Em falta&rdquo;.</DialogDescription>
            </DialogHeader>
            <div className="flex flex-col gap-1.5">
                <Label htmlFor={`${id}-qtd`}>Quantidade ({unitLabel(item.unidade)})</Label>
                <DecimalInput id={`${id}-qtd`} value={value} autoFocus aria-invalid={error !== null} onValueChange={setValue} />
                {error && <p className="text-xs text-destructive">{error}</p>}
            </div>
            <DialogFooter>
                <Button type="button" variant="outline" onClick={onCancel} disabled={pending}>
                    Cancelar
                </Button>
                <Button type="button" disabled={error !== null || pending} onClick={() => value !== null && onSave(value)}>
                    {pending ? "Salvando…" : "Salvar"}
                </Button>
            </DialogFooter>
        </>
    )
}
