"use client"

import { useMemo, useState } from "react"
import { AnimatePresence, motion } from "framer-motion"
import { ClipboardCheck } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { ConfirmDialog } from "@/components/ui/confirm-dialog"
import { listItem } from "@/components/motion/presets"
import { planMerge, type MergeTarget } from "../merge"
import { reviewItemSchema, type ReviewItem } from "../schemas"
import type { PantryItemDto, PantrySubmissionDto } from "../types"
import { useCancelPantrySubmission, useSavePantryReview } from "../hooks/usePantry"
import { ReviewItemEditor, reviewDraftIssues, type ReviewDraft } from "./ReviewItemEditor"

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

/** Conferência: os itens propostos pela IA, editáveis e removíveis; salva tudo de uma vez ou descarta. */
export function ReviewPanel({ submission, existing, categories }: ReviewPanelProps) {
    const [drafts, setDrafts] = useState<ReviewDraft[]>(() => submission.propostas.map((item) => ({ ...item })))
    const [confirmCancel, setConfirmCancel] = useState(false)
    const save = useSavePantryReview()
    const cancel = useCancelPantrySubmission()
    const busy = save.isPending || cancel.isPending
    const targets = useMemo(() => reviewMergeTargets(drafts, existing), [drafts, existing])
    const ready = drafts.length > 0 && drafts.every((draft) => reviewDraftIssues(draft).length === 0 && draftToReviewItem(draft) !== null)
    const suggestions = useMemo(() => [...new Set([...categories, ...drafts.flatMap((draft) => draft.categorias)])], [categories, drafts])

    const submit = () => {
        const items = drafts.map(draftToReviewItem)
        if (items.some((item) => item === null)) return
        save.mutate({ id: submission.id, revisao: submission.revisao, itens: items as ReviewItem[] })
    }

    return (
        <Card>
            <CardHeader>
                <CardTitle className="flex items-center gap-2 text-base">
                    <ClipboardCheck className="h-5 w-5" aria-hidden />
                    Conferência
                </CardTitle>
                <CardDescription>Confira o que a IA leu. Edite ou remova o que precisar e salve tudo de uma vez.</CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col gap-4">
                {drafts.length === 0 ? (
                    <p className="text-sm text-muted-foreground">Nenhum item na conferência. Cancele para fazer um novo envio.</p>
                ) : (
                    <ul className="flex flex-col gap-3">
                        <AnimatePresence initial={false}>
                            {drafts.map((draft, index) => (
                                <motion.li key={draft.chave} variants={listItem} initial="hidden" animate="visible" exit="exit">
                                    <ReviewItemEditor
                                        item={draft}
                                        photos={submission.fotos}
                                        mergeTarget={targets[index] ?? null}
                                        categorySuggestions={suggestions}
                                        disabled={busy}
                                        onChange={(next) => setDrafts((current) => current.map((row, i) => (i === index ? next : row)))}
                                        onRemove={() => setDrafts((current) => current.filter((_, i) => i !== index))}
                                    />
                                </motion.li>
                            ))}
                        </AnimatePresence>
                    </ul>
                )}
                {drafts.length > 0 && !ready && <p className="text-xs text-destructive">Complete os itens destacados para salvar.</p>}
                <div className="flex flex-wrap justify-end gap-2">
                    <Button type="button" variant="outline" disabled={busy} onClick={() => setConfirmCancel(true)}>
                        Cancelar
                    </Button>
                    <Button type="button" disabled={!ready || busy} onClick={submit}>
                        {save.isPending ? "Salvando…" : "Salvar na despensa"}
                    </Button>
                </div>
            </CardContent>
            <ConfirmDialog
                open={confirmCancel}
                onOpenChange={setConfirmCancel}
                title="Descartar a conferência?"
                description="Nada será gravado e as fotos do envio serão apagadas."
                confirmLabel="Descartar"
                cancelLabel="Voltar"
                variant="destructive"
                pending={cancel.isPending}
                onConfirm={() => cancel.mutate({ id: submission.id, revisao: submission.revisao }, { onSettled: () => setConfirmCancel(false) })}
            />
        </Card>
    )
}
