"use client"

import { useId, useState } from "react"
import axios from "axios"
import { useQueryClient } from "@tanstack/react-query"
import { Trash2 } from "lucide-react"
import { Button } from "@/components/ui/button"
import { ConfirmDialog } from "@/components/ui/confirm-dialog"
import { Label } from "@/components/ui/label"
import { ResponsivePanel } from "@/components/ui/responsive-panel"
import { PANTRY_MESSAGES, PANTRY_PACKAGE_LABELS, removeItemQuestion } from "../constants"
import { pantryKeys, useAdjustPantryQuantity, useRemovePantryItem } from "../hooks/usePantry"
import type { PantryItemDto } from "../types"
import { PantryItemDetails } from "./PantryItemDetails"
import { PantryItemThumbnail } from "./PantryItemThumbnail"
import { QuantityStepper } from "./QuantityStepper"

const FOOTER_BUTTON = "h-11 w-full sm:w-auto md:h-9"

interface PantryItemSheetProps {
    item: PantryItemDto
    open: boolean
    onClose: () => void
    /** Quem recebe o foco ao fechar (a linha que abriu ou, se o item saiu, um alvo estável). */
    returnFocus?: () => HTMLElement | null
    /** O item saiu da despensa (removido aqui ou em outra aba, 404): chamado antes de fechar. */
    onRemoved?: () => void
}

/**
 * Painel do item salvo: painel inferior no celular, janela a partir de `md`. Quem usa monta um painel novo (`key`) a
 * cada abertura, então fechar sem salvar descarta a mudança; o item continua montado durante a animação de saída.
 */
export function PantryItemSheet({ item, open, onClose, returnFocus, onRemoved }: PantryItemSheetProps) {
    const id = useId()
    const queryClient = useQueryClient()
    const adjust = useAdjustPantryQuantity()
    const remove = useRemovePantryItem()
    const [value, setValue] = useState<number | null>(item.quantidade)
    const [confirmRemove, setConfirmRemove] = useState(false)
    const error = value === null ? "Informe a quantidade" : value < 0 ? "A quantidade não pode ser negativa" : null
    const busy = adjust.isPending || remove.isPending
    /** O item sumiu (removido em outra aba): fecha o painel e relê a lista; o aviso de erro já saiu no hook. */
    const closeIfGone = (failure: unknown) => {
        if (!axios.isAxiosError(failure) || failure.response?.status !== 404) return
        onRemoved?.()
        setConfirmRemove(false)
        onClose()
        void queryClient.invalidateQueries({ queryKey: pantryKeys.itemsRoot })
        void queryClient.invalidateQueries({ queryKey: pantryKeys.categories })
    }

    return (
        <ResponsivePanel
            open={open}
            onOpenChange={(next) => !next && !busy && onClose()}
            mobile="sheet"
            returnFocus={returnFocus}
            title={item.nome}
            footer={
                <>
                    <Button type="button" variant="outline" className={`${FOOTER_BUTTON} text-destructive hover:text-destructive sm:mr-auto`} disabled={busy} onClick={() => setConfirmRemove(true)}>
                        <Trash2 className="mr-1 h-4 w-4" aria-hidden />
                        Remover
                    </Button>
                    <Button
                        type="button"
                        className={FOOTER_BUTTON}
                        disabled={error !== null || value === item.quantidade || busy}
                        onClick={() => value !== null && adjust.mutate({ id: item.id, quantidade: value }, { onSuccess: onClose, onError: closeIfGone })}
                    >
                        {adjust.isPending ? "Salvando…" : "Salvar"}
                    </Button>
                </>
            }
        >
        <div className="flex min-w-0 flex-col gap-5">
            <div className="flex min-w-0 items-center gap-4">
                <PantryItemThumbnail item={item} size="lg" />
                {value === 0 && <p className="text-sm font-medium text-destructive">{PANTRY_MESSAGES.outOfStock}</p>}
            </div>
            <PantryItemDetails item={item} />
            <div className="flex flex-col gap-1.5">
                <Label htmlFor={`${id}-qtd`}>Quantidade ({PANTRY_PACKAGE_LABELS[item.embalagem].plural})</Label>
                <QuantityStepper id={`${id}-qtd`} value={value} label={PANTRY_PACKAGE_LABELS[item.embalagem].plural} disabled={busy} invalid={error !== null} onChange={setValue} />
                {error ? <p className="text-xs text-destructive">{error}</p> : <p className="text-xs text-muted-foreground">Com zero, o item continua na lista como &ldquo;Em falta&rdquo;.</p>}
            </div>
            <ConfirmDialog
                open={confirmRemove}
                onOpenChange={setConfirmRemove}
                title={removeItemQuestion(item.nome)}
                description="As fotos do item também serão apagadas."
                confirmLabel="Remover"
                cancelLabel="Cancelar"
                variant="destructive"
                touch
                pending={remove.isPending}
                onConfirm={() =>
                    remove.mutate(item.id, {
                        onSuccess: () => {
                            onRemoved?.()
                            setConfirmRemove(false)
                            onClose()
                        },
                        onError: closeIfGone,
                    })
                }
            />
        </div>
        </ResponsivePanel>
    )
}
