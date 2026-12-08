"use client"

import type { ReactNode } from "react"
import { Plus } from "lucide-react"
import { SortableList, type DragHandleProps } from "@nandobfer/integracoes/react"
import { Button } from "@/components/ui/button"

interface LandingItemsShellProps<T> {
    items: readonly T[]
    getId: (item: T) => string
    label: string
    itemName: (item: T, index: number) => string
    max: number
    min: number
    addLabel: string
    onAdd: () => void
    onReorder: (ids: string[]) => void
    renderItem: (item: T, index: number, drag: DragHandleProps) => ReactNode
    disabled?: boolean
    error?: string
    emptyTitle: string
}

/** Lista editável do rascunho: arrastar para reordenar (`SortableList` da lib), adicionar até o limite e o erro da lista. */
export function LandingItemsShell<T>({ items, getId, label, itemName, max, min, addLabel, onAdd, onReorder, renderItem, disabled, error, emptyTitle }: LandingItemsShellProps<T>) {
    const index = (item: T) => items.indexOf(item)
    return (
        <div className="flex flex-col gap-3">
            {items.length ? (
                <SortableList
                    items={items}
                    getId={getId}
                    label={label}
                    disabled={disabled}
                    handleLabel={(item) => `Arrastar ${itemName(item, index(item))}`}
                    handleTooltip="Arraste para mudar a ordem na página"
                    onReorder={onReorder}
                    renderItem={(item, drag) => renderItem(item, index(item), drag)}
                />
            ) : (
                <div className="rounded-md border border-dashed border-border px-4 py-6 text-center">
                    <p className="text-sm font-medium">{emptyTitle}</p>
                    <p className="text-xs text-muted-foreground">Adicione até {max}.</p>
                </div>
            )}
            {error && (
                <p role="alert" className="text-xs text-destructive">
                    {error}
                </p>
            )}
            <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs text-muted-foreground">
                    {items.length} de {max}
                    {min > 0 ? ` (mínimo ${min})` : ""}
                </span>
                <Button type="button" size="sm" variant="outline" className="bg-transparent" disabled={disabled || items.length >= max} onClick={onAdd}>
                    <Plus className="h-4 w-4" />
                    {addLabel}
                </Button>
            </div>
        </div>
    )
}
