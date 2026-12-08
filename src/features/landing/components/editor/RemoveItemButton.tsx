"use client"

import { Trash2 } from "lucide-react"
import { Button } from "@/components/ui/button"

/** Remover um item de lista do rascunho (o nome acessível diz qual, ou por que não pode). */
export function RemoveItemButton({ label, disabled, onClick }: { label: string; disabled?: boolean; onClick: () => void }) {
    return (
        <Button type="button" variant="ghost" size="icon" className="h-8 w-8 shrink-0 text-muted-foreground hover:text-destructive" aria-label={label} title={label} disabled={disabled} onClick={onClick}>
            <Trash2 className="h-4 w-4" />
        </Button>
    )
}
