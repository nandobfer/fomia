"use client"

import { useMemo, useState } from "react"
import { AnimatePresence, motion } from "framer-motion"
import { ConfirmDialog } from "@/components/ui/confirm-dialog"
import { listItem } from "@/components/motion/presets"
import { planMerge, type MergeTarget } from "../merge"
import { reviewItemSchema, type ReviewItem } from "../schemas"
import type { PantryItemDto, PantrySubmissionDto } from "../types"
import { useCancelPantrySubmission, useSavePantryReview } from "../hooks/usePantry"
import { ReviewActionBar } from "./ReviewActionBar"
import { ReviewHeader } from "./ReviewHeader"
import { ReviewItemCard } from "./ReviewItemCard"
import { reviewDraftIssues, type ReviewDraft } from "./ReviewItemEditor"
import { ReviewItemSheet } from "./ReviewItemSheet"

/** Item incompleto: falta nome, quantidade maior que zero ou unidade, ou não passa no schema. */
const incomplete = (draft: ReviewDraft) => reviewDraftIssues(draft).length > 0 || draftToReviewItem(draft) === null

/**
 * Ordem da tela (chaves): incompletos primeiro, mantendo a ordem relativa. Calculada UMA vez, ao abrir a conferência;
 * os rascunhos continuam na ordem da IA (a soma e o salvar dependem dela).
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
    const parsed = reviewItemSchema.safeParse({ ...draft, nutricionalExtra: draft.nutricionalExtra.filter((row) => row.nome.trim()) })
    return parsed.success ? parsed.data : null
}

/** Aviso "Será somado a…" de cada item, pela mesma regra do servidor (itens incompletos ficam sem aviso). */
export function reviewMergeTargets(drafts: readonly ReviewDraft[], existing: readonly PantryItemDto[]): (MergeTarget | null)[] {
    const valid = drafts.map((draft, index) => ({ index, item: draftToReviewItem(draft) })).filter((row): row is { index: number; item: ReviewItem } => row.item !== null)
    const plan = planMerge(
        existing.map((item) => ({ ...item })),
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
}

/**
 * Conferência (ocupa a tela): cartões resumidos (incompletos primeiro, ordem fixa desde a abertura), edição completa
 * em painel e a barra presa à base com "Cancelar" e "Salvar na despensa".
 */
export function ReviewPanel({ submission, existing, categories }: ReviewPanelProps) {
    const [drafts, setDrafts] = useState<ReviewDraft[]>(() => submission.propostas.map((item) => ({ ...item })))
    const [order] = useState(() => reviewDisplayOrder(submission.propostas))
    const [editing, setEditing] = useState<string | null>(null)
    const [confirmCancel, setConfirmCancel] = useState(false)
    const save = useSavePantryReview()
    const cancel = useCancelPantrySubmission()
    const busy = save.isPending || cancel.isPending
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
        save.mutate({ id: submission.id, revisao: submission.revisao, itens: items as ReviewItem[] })
    }

    return (
        <div className="flex flex-col gap-4">
            <ReviewHeader summary={reviewSummary(drafts.length, incompletos)} hasIssues={incompletos > 0} />
            {drafts.length === 0 ? (
                <p className="rounded-lg border border-dashed px-4 py-8 text-center text-sm text-muted-foreground">Nenhum item na conferência. Cancele para fazer um novo envio.</p>
            ) : (
                <ul className="grid grid-cols-1 gap-2 lg:grid-cols-[repeat(2,minmax(0,1fr))]">
                    <AnimatePresence initial={false}>
                        {shown.map((index) => {
                            const draft = drafts[index]!
                            return (
                                <motion.li key={draft.chave} className="min-w-0" variants={listItem} initial="hidden" animate="visible" exit="exit">
                                    <ReviewItemCard item={draft} photos={submission.fotos} mergeTarget={targets[index] ?? null} disabled={busy} onOpen={() => setEditing(draft.chave)} />
                                </motion.li>
                            )
                        })}
                    </AnimatePresence>
                </ul>
            )}
            <ReviewActionBar ready={ready} busy={busy} saving={save.isPending} pendingIssues={drafts.length > 0 && !ready} onCancel={() => setConfirmCancel(true)} onSave={submit} />
            <ReviewItemSheet
                item={editingDraft}
                photos={submission.fotos}
                mergeTarget={editingIndex >= 0 ? (targets[editingIndex] ?? null) : null}
                categorySuggestions={suggestions}
                disabled={busy}
                onChange={(next) => setDrafts((current) => current.map((row) => (row.chave === next.chave ? next : row)))}
                onRemove={() => {
                    setDrafts((current) => current.filter((row) => row.chave !== editing))
                    setEditing(null)
                }}
                onClose={() => setEditing(null)}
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
                onConfirm={() => cancel.mutate({ id: submission.id, revisao: submission.revisao }, { onSettled: () => setConfirmCancel(false) })}
            />
        </div>
    )
}
