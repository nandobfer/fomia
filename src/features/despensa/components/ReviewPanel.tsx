"use client"

import { useMemo, useRef, useState } from "react"
import { AnimatePresence, motion } from "framer-motion"
import { ConfirmDialog } from "@/components/ui/confirm-dialog"
import { fadeUp, listItem } from "@/components/motion/presets"
import { useShake } from "@/components/motion/useShake"
import { planMerge, type MergeTarget } from "../merge"
import { reviewItemSchema, type ReviewItem } from "../schemas"
import type { PantryItemDto, PantrySaveResultDto, PantrySubmissionDto } from "../types"
import { useCancelPantrySubmission, useSavePantryReview } from "../hooks/usePantry"
import { REVIEW_ACTION_BAR_PANEL_CLASS, ReviewActionBar } from "./ReviewActionBar"
import { ReviewHeader } from "./ReviewHeader"
import { ReviewItemCard } from "./ReviewItemCard"
import { reviewDraftIssues, reviewDraftPayload, type ReviewDraft } from "./ReviewItemEditor"
import { ReviewItemSheet } from "./ReviewItemSheet"

/**
 * Item incompleto: a mesma lista que destaca o cartão e explica no editor (nome, embalagens, tipo, conteúdo e o schema do
 * salvar). `reviewDraftIssues` nunca fica vazia quando o schema recusa, então salvar e destaque não divergem.
 */
const incomplete = (draft: ReviewDraft) => reviewDraftIssues(draft).length > 0

/**
 * Ordem da tela (chaves): os incompletos primeiro, mantendo a ordem relativa. Calculada UMA vez, ao abrir a
 * conferência; os rascunhos continuam na ordem da IA (a soma e o salvar dependem dela).
 */
export function reviewDisplayOrder(drafts: readonly ReviewDraft[]): string[] {
    return [...drafts.filter(incomplete), ...drafts.filter((draft) => !incomplete(draft))].map((draft) => draft.chave)
}

/** Resumo do topo: "2 itens · 1 incompleto"; sem pendências, só "2 itens". */
export function reviewSummary(total: number, incompletos: number): string {
    const itens = `${total} ${total === 1 ? "item" : "itens"}`
    return incompletos > 0 ? `${itens} · ${incompletos} ${incompletos === 1 ? "incompleto" : "incompletos"}` : itens
}
/** Item da conferência pronto para salvar (linhas extras sem nome saem); `null` se ainda estiver incompleto. */
export function draftToReviewItem(draft: ReviewDraft): ReviewItem | null {
    const parsed = reviewItemSchema.safeParse(reviewDraftPayload(draft))
    return parsed.success ? parsed.data : null
}

/** Aviso "Será somado a…" de cada item, pela mesma regra do servidor (itens incompletos ficam sem aviso). */
export function reviewMergeTargets(drafts: readonly ReviewDraft[], existing: readonly PantryItemDto[]): (MergeTarget | null)[] {
    const valid = drafts.map((draft, index) => ({ index, item: draftToReviewItem(draft) })).filter((row): row is { index: number; item: ReviewItem } => row.item !== null)
    const plan = planMerge(
        existing.map((item) => ({ ...item, fotos: item.fotos.map((foto) => foto.id) })),
        valid.map(({ item }) => item),
    )
    const targets: (MergeTarget | null)[] = drafts.map(() => null)
    valid.forEach(({ index }, position) => {
        const target = plan.destinos[position] ?? null
        // Destino dentro da conferência aponta para a posição na lista válida: traduz para a posição na tela.
        targets[index] = target && target.tipo === "conferencia" ? { ...target, indice: valid[target.indice]?.index ?? target.indice } : target
    })
    return targets
}

interface ReviewPanelProps {
    submission: PantrySubmissionDto
    existing: readonly PantryItemDto[]
    categories: readonly string[]
    /** Texto do botão de salvar. */
    saveLabel?: string
    /** Aviso próprio ao salvar. */
    successToast?: (result: PantrySaveResultDto, itens: readonly ReviewItem[]) => string
    onSaved?: (result: PantrySaveResultDto, itens: readonly ReviewItem[]) => void
    onCanceled?: () => void
    /** Montada dentro de um painel: a barra encosta na base do corpo do painel, não da página. */
    inPanel?: boolean
    /** Sem o título "Conferência" (o painel já tem o dele). */
    hideHeader?: boolean
}

/**
 * Conferência (ocupa a tela): cartões resumidos (incompletos primeiro, ordem fixa desde a abertura), edição completa em
 * painel e a barra presa à base com "Cancelar" e "Salvar na despensa". Um produto novo do "Adicionar produto" chega
 * como um item só (sem nome quando só o código foi lido: "Informe o nome").
 */
export function ReviewPanel({ submission, existing, categories, saveLabel, successToast, onSaved, onCanceled, inPanel = false, hideHeader = false }: ReviewPanelProps) {
    const [drafts, setDrafts] = useState<ReviewDraft[]>(() => submission.propostas.map((item) => ({ ...item })))
    const [order] = useState(() => reviewDisplayOrder(submission.propostas))
    const [editing, setEditing] = useState<string | null>(null)
    const [confirmCancel, setConfirmCancel] = useState(false)
    /**
     * Foco ao fechar a edição: o cartão que a abriu (guardado no clique) ou, se o item saiu da conferência, a própria
     * conferência. A remoção escolhe o alvo estável explicitamente: o cartão ainda pode estar na página durante a
     * animação de saída e sumiria com o foco.
     */
    const panelRef = useRef<HTMLDivElement>(null)
    const focusAfterEdit = useRef<{ opener: HTMLElement | null; removed: boolean }>({ opener: null, removed: false })
    const returnFocus = () => {
        const { opener, removed } = focusAfterEdit.current
        return !removed && opener?.isConnected ? opener : panelRef.current
    }
    const save = useSavePantryReview({ successToast })
    const cancel = useCancelPantrySubmission()
    const busy = save.isPending || cancel.isPending
    /** Salvar falhou (o aviso sai no toast do hook): a barra de ações treme. */
    const [actionsRef, shakeActions] = useShake()
    const targets = useMemo(() => reviewMergeTargets(drafts, existing), [drafts, existing])
    const incompletos = drafts.filter(incomplete).length
    const ready = drafts.length > 0 && incompletos === 0
    const suggestions = useMemo(() => [...new Set([...categories, ...drafts.flatMap((draft) => draft.categorias)])], [categories, drafts])
    const indexOf = (chave: string) => drafts.findIndex((draft) => draft.chave === chave)
    const shown = order.map(indexOf).filter((index) => index >= 0)
    const editingIndex = editing ? indexOf(editing) : -1
    const editingDraft = editingIndex >= 0 ? drafts[editingIndex]! : null

    const submit = () => {
        const items = drafts.map(draftToReviewItem)
        if (items.some((item) => item === null)) return
        const itens = items as ReviewItem[]
        save.mutate({ id: submission.id, revisao: submission.revisao, itens }, { onSuccess: (result) => onSaved?.(result, itens), onError: shakeActions })
    }

    return (
        <div ref={panelRef} tabIndex={-1} className="flex flex-1 flex-col gap-4 outline-none" data-testid="review-panel">
            {!hideHeader && <ReviewHeader summary={reviewSummary(drafts.length, incompletos)} hasIssues={incompletos > 0} />}
            {hideHeader && (
                <p className={incompletos > 0 ? "text-sm font-medium text-destructive" : "text-sm font-medium text-foreground"} role="status" data-testid="review-summary">
                    {reviewSummary(drafts.length, incompletos)}
                </p>
            )}
            {drafts.length === 0 ? (
                <motion.p className="rounded-lg border border-dashed px-4 py-8 text-center text-sm text-muted-foreground" variants={fadeUp} initial="hidden" animate="visible">
                    Nenhum item na conferência. Cancele para fazer um novo envio.
                </motion.p>
            ) : (
                <ul className={inPanel ? "grid grid-cols-1 gap-2" : "grid grid-cols-1 gap-2 lg:grid-cols-[repeat(2,minmax(0,1fr))]"}>
                    <AnimatePresence initial={false}>
                        {shown.map((index) => {
                            const draft = drafts[index]!
                            return (
                                <motion.li key={draft.chave} className="min-w-0" variants={listItem} initial="hidden" animate="visible" exit="exit">
                                    <ReviewItemCard
                                        item={draft}
                                        photos={submission.fotos}
                                        mergeTarget={targets[index] ?? null}
                                        disabled={busy}
                                        onOpen={(trigger) => {
                                            focusAfterEdit.current = { opener: trigger, removed: false }
                                            setEditing(draft.chave)
                                        }}
                                    />
                                </motion.li>
                            )
                        })}
                    </AnimatePresence>
                </ul>
            )}
            <ReviewActionBar
                ready={ready}
                busy={busy}
                saving={save.isPending}
                pendingIssues={drafts.length > 0 && incompletos > 0}
                saveLabel={saveLabel}
                className={inPanel ? REVIEW_ACTION_BAR_PANEL_CLASS : undefined}
                onCancel={() => setConfirmCancel(true)}
                onSave={submit}
                shakeRef={actionsRef}
            />
            <ReviewItemSheet
                item={editingDraft}
                photos={submission.fotos}
                mergeTarget={editingIndex >= 0 ? (targets[editingIndex] ?? null) : null}
                categorySuggestions={suggestions}
                disabled={busy}
                onChange={(next) => setDrafts((current) => current.map((row) => (row.chave === next.chave ? next : row)))}
                onRemove={() => {
                    focusAfterEdit.current = { ...focusAfterEdit.current, removed: true }
                    setDrafts((current) => current.filter((row) => row.chave !== editing))
                    setEditing(null)
                }}
                onClose={() => setEditing(null)}
                returnFocus={returnFocus}
            />
            <ConfirmDialog
                open={confirmCancel}
                onOpenChange={setConfirmCancel}
                title="Descartar a conferência?"
                description="Nada será gravado e as fotos do envio serão apagadas."
                confirmLabel="Descartar"
                cancelLabel="Voltar"
                variant="destructive"
                touch
                pending={cancel.isPending}
                onConfirm={() =>
                    cancel.mutate(
                        { id: submission.id, revisao: submission.revisao },
                        {
                            onSuccess: () => onCanceled?.(),
                            onSettled: () => setConfirmCancel(false),
                        },
                    )
                }
            />
        </div>
    )
}
