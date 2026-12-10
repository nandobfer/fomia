"use client"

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
    /** Código do produto escaneado quando este é o item marcado (o campo fica só de leitura). */
    scannedCode?: string | null
    disabled?: boolean
    onChange: (next: ReviewDraft) => void
    onRemove: () => void
    onClose: () => void
    /** Quem recebe o foco ao fechar (o cartão que abriu ou, se o item saiu, a conferência). */
    returnFocus?: () => HTMLElement | null
}

const FOOTER_BUTTON = "h-11 w-full sm:w-auto md:h-9"

/** Edição completa de um item da conferência: tela cheia no celular, janela a partir de `md`. Cada mudança vale na hora. */
export function ReviewItemSheet({ item, photos, mergeTarget, categorySuggestions, scannedCode = null, disabled, onChange, onRemove, onClose, returnFocus }: ReviewItemSheetProps) {
    return (
        <ResponsivePanel
            open={item !== null}
            onOpenChange={(open) => !open && onClose()}
            mobile="fullscreen"
            returnFocus={returnFocus}
            className="md:max-w-2xl"
            title={item ? item.nome.trim() || "Item sem nome" : ""}
            footer={
                <>
                    <Button type="button" variant="outline" className={`${FOOTER_BUTTON} text-destructive hover:text-destructive`} disabled={disabled} onClick={onRemove}>
                        <Trash2 className="mr-1 h-4 w-4" aria-hidden />
                        Remover da conferência
                    </Button>
                    <Button type="button" className={FOOTER_BUTTON} onClick={onClose}>
                        <Check className="mr-1 h-4 w-4" aria-hidden />
                        Concluir
                    </Button>
                </>
            }
        >
            {item && <ReviewItemEditor item={item} photos={photos} mergeTarget={mergeTarget} categorySuggestions={categorySuggestions} scannedCode={scannedCode} disabled={disabled} onChange={onChange} />}
        </ResponsivePanel>
    )
}
