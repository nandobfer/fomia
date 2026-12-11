"use client"

import { useId, useState } from "react"
import axios from "axios"
import { useQueryClient } from "@tanstack/react-query"
import { AnimatePresence, motion } from "framer-motion"
import { Trash2 } from "lucide-react"
import { TextSwap } from "@/components/motion/PresenceSwap"
import { popIn } from "@/components/motion/presets"
import { useShake } from "@/components/motion/useShake"
import { Button } from "@/components/ui/button"
import { ConfirmDialog } from "@/components/ui/confirm-dialog"
import { Label } from "@/components/ui/label"
import { ResponsivePanel } from "@/components/ui/responsive-panel"
import { PANTRY_MESSAGES, PANTRY_PACKAGE_LABELS, removeItemQuestion } from "../constants"
import { pantryKeys, useAdjustPantryQuantity, useRemovePantryItem } from "../hooks/usePantry"
import type { PantryItemDto } from "../types"
import { PantryItemDetails } from "./PantryItemDetails"
import { PantryItemGallery } from "./PantryItemGallery"
import { PantryItemPhotoButton } from "./PantryItemPhotoButton"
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
    /** Item devolvido depois de trocar, remover ou escolher a capa: quem abriu atualiza o painel na hora. */
    onItemChange?: (item: PantryItemDto) => void
}

/**
 * Painel do item salvo: painel inferior no celular, janela a partir de `md`. Quem usa monta um painel novo (`key`) a
 * cada abertura, então fechar sem salvar descarta a mudança; o item continua montado durante a animação de saída.
 */
export function PantryItemSheet({ item, open, onClose, returnFocus, onRemoved, onItemChange }: PantryItemSheetProps) {
    const id = useId()
    const queryClient = useQueryClient()
    const adjust = useAdjustPantryQuantity()
    const remove = useRemovePantryItem()
    const [value, setValue] = useState<number | null>(item.quantidade)
    const [confirmRemove, setConfirmRemove] = useState(false)
    const error = value === null ? "Informe a quantidade" : value < 0 ? "A quantidade não pode ser negativa" : null
    const busy = adjust.isPending || remove.isPending
    const [footerRef, shakeFooter] = useShake()
    /**
     * O item sumiu (removido em outra aba): fecha o painel e relê a lista; o aviso de erro já saiu no hook. Outra falha
     * (ex.: 500) deixa o painel aberto e treme as ações (`shakeOnError`); na remoção, a confirmação fecha antes, para a
     * tremida aparecer.
     */
    const closeIfGone = (failure: unknown) => {
        if (!axios.isAxiosError(failure) || failure.response?.status !== 404) {
            setConfirmRemove(false)
            shakeFooter()
            return
        }
        leaveGone()
    }
    /** O item saiu da despensa: fecha o painel e relê a lista e as categorias. */
    const leaveGone = () => {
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
                <div ref={footerRef} className="flex w-full flex-col-reverse gap-2 sm:flex-row sm:justify-end" data-testid="pantry-item-actions">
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
                </div>
            }
        >
        <div className="flex min-w-0 flex-col gap-5">
            <div className="flex min-w-0 items-center gap-4">
                <PantryItemPhotoButton item={item} onItemChange={(next) => onItemChange?.(next)} onItemGone={leaveGone} />
                <AnimatePresence initial={false}>
                    {value === 0 && (
                        <motion.p key="em-falta" className="text-sm font-medium text-destructive" variants={popIn} initial="hidden" animate="visible" exit="exit">
                            {PANTRY_MESSAGES.outOfStock}
                        </motion.p>
                    )}
                </AnimatePresence>
            </div>
            <PantryItemGallery item={item} onItemChange={(next) => onItemChange?.(next)} onItemGone={leaveGone} />
            <PantryItemDetails item={item} />
            <div className="flex flex-col gap-1.5">
                <Label htmlFor={`${id}-qtd`}>Quantidade ({PANTRY_PACKAGE_LABELS[item.embalagem].plural})</Label>
                <QuantityStepper id={`${id}-qtd`} value={value} label={PANTRY_PACKAGE_LABELS[item.embalagem].plural} disabled={busy} invalid={error !== null} onChange={setValue} />
                <p className={error ? "text-xs text-destructive" : "text-xs text-muted-foreground"}>
                    <TextSwap value={error ?? "dica"}>{error ?? <>Com zero, o item continua na lista como &ldquo;Em falta&rdquo;.</>}</TextSwap>
                </p>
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
