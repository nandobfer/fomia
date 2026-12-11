"use client"

import { useState } from "react"
import { Check, Trash2 } from "lucide-react"
import { Button } from "@/components/ui/button"
import { ResponsivePanel } from "@/components/ui/responsive-panel"
import type { MergeTarget } from "../merge"
import type { PantrySubmissionPhotoDto } from "../types"
import { ReviewItemEditor, type ReviewDraft } from "./ReviewItemEditor"

interface ReviewItemSheetProps {
    /** Item em edição; `null` fecha o painel. */
    item: ReviewDraft | null
    photos: readonly PantrySubmissionPhotoDto[]
    mergeTarget: MergeTarget | null
    categorySuggestions: readonly string[]
    /** Produto novo de um item da nota: o nome como impresso na nota. */
    nomeNota?: string | null
    /** Texto do botão de remover (o depara usa "Desfazer produto novo"). */
    removeLabel?: string
    disabled?: boolean
    onChange: (next: ReviewDraft) => void
    onRemove: () => void
    onClose: () => void
    /** Quem recebe o foco ao fechar (o cartão que abriu ou, se o item saiu, a conferência). */
    returnFocus?: () => HTMLElement | null
}

const FOOTER_BUTTON = "h-11 w-full sm:w-auto md:h-9"

/**
 * Edição completa de um item da conferência: tela cheia no celular, janela a partir de `md`. Cada mudança vale na hora.
 * A abertura vem de `item`, mas o conteúdo mostra o último item aberto: ao fechar (Concluir, Esc, remover), título e
 * campos continuam no painel durante a animação de saída, em vez de sumirem antes dela.
 */
export function ReviewItemSheet({ item, photos, mergeTarget, categorySuggestions, nomeNota = null, removeLabel = "Remover da conferência", disabled, onChange, onRemove, onClose, returnFocus }: ReviewItemSheetProps) {
    const [lastItem, setLastItem] = useState(item)
    const [lastMergeTarget, setLastMergeTarget] = useState(mergeTarget)
    const [lastNomeNota, setLastNomeNota] = useState(nomeNota)
    if (item !== null && (item !== lastItem || mergeTarget !== lastMergeTarget || nomeNota !== lastNomeNota)) {
        setLastItem(item)
        setLastMergeTarget(mergeTarget)
        setLastNomeNota(nomeNota)
    }
    const open = item !== null
    const shown = item ?? lastItem
    const shownMergeTarget = open ? mergeTarget : lastMergeTarget
    return (
        <ResponsivePanel
            open={open}
            onOpenChange={(open) => !open && onClose()}
            mobile="fullscreen"
            returnFocus={returnFocus}
            className="md:max-w-2xl"
            title={shown ? shown.nome.trim() || "Item sem nome" : ""}
            footer={
                <>
                    <Button type="button" variant="outline" className={`${FOOTER_BUTTON} text-destructive hover:text-destructive`} disabled={disabled || !open} onClick={onRemove}>
                        <Trash2 className="mr-1 h-4 w-4" aria-hidden />
                        {removeLabel}
                    </Button>
                    <Button type="button" className={FOOTER_BUTTON} disabled={!open} onClick={onClose}>
                        <Check className="mr-1 h-4 w-4" aria-hidden />
                        Concluir
                    </Button>
                </>
            }
        >
            {/* Fechando, o editor fica só para a saída: desabilitado, sem gravar mudanças no item que já saiu da edição. */}
            {/* Um editor por item (`key`): o texto ainda não confirmado de um item (ex.: categoria digitada) nunca passa para outro. */}
            {shown && <ReviewItemEditor key={shown.chave} item={shown} photos={photos} mergeTarget={shownMergeTarget} categorySuggestions={categorySuggestions} nomeNota={open ? nomeNota : lastNomeNota} disabled={disabled || !open} onChange={(next) => open && onChange(next)} />}
        </ResponsivePanel>
    )
}
