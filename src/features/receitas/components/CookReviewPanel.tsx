"use client"

import { useState } from "react"
import { Check, CookingPot, Loader2 } from "lucide-react"
import { toast } from "sonner"
import { ErrorState } from "@/components/feedback/ErrorState"
import { Collapse } from "@/components/motion/Collapse"
import { PresenceSwap } from "@/components/motion/PresenceSwap"
import { PRESS_FEEDBACK_CLASS } from "@/components/motion/presets"
import { Button } from "@/components/ui/button"
import { ResponsivePanel } from "@/components/ui/responsive-panel"
import { Skeleton } from "@/components/ui/skeleton"
import { DecimalInput } from "@/features/despensa/components/DecimalInput"
import { packageLabel } from "@/features/despensa/units"
import { apiErrorCode, apiErrorMessage } from "@/lib/api"
import { cn } from "@/lib/utils"
import { planCookDiscount } from "../cook-plan"
import { formatPackageFraction } from "../format"
import { useCookRecipe, useCookReview } from "../hooks/useRecipes"
import type { CookRowDto } from "../types"

interface Choice {
    checked: boolean
    desconto: number | null
}

const initialChoices = (rows: readonly CookRowDto[]): Record<string, Choice> => Object.fromEntries(rows.map((row) => [row.itemId, { checked: !row.indisponivel, desconto: row.sugerido }]))

/** Mensagem do fim do "Cozinhei". */
export function cookedMessage(descontados: number, indisponiveis: readonly string[]): string {
    const base = descontados === 0 ? "Receita marcada como cozinhada." : `Despensa atualizada: ${descontados} ${descontados === 1 ? "item descontado" : "itens descontados"}.`
    return indisponiveis.length ? `${base} Fora do desconto (saíram da despensa): ${indisponiveis.join(", ")}.` : base
}

function CookRows({ rows, versaoAtual, recipeId, onDone }: { rows: CookRowDto[]; versaoAtual: number; recipeId: string; onDone: () => void }) {
    const [choices, setChoices] = useState(() => initialChoices(rows))
    const cook = useCookRecipe(recipeId)
    const invalid = rows.some((row) => choices[row.itemId]?.checked && (choices[row.itemId]?.desconto === null || (choices[row.itemId]?.desconto ?? 0) < 0))
    const set = (itemId: string, next: Partial<Choice>) => setChoices((current) => ({ ...current, [itemId]: { ...current[itemId]!, ...next } }))
    const confirm = () => {
        const itens = rows.filter((row) => !row.indisponivel && choices[row.itemId]?.checked).map((row) => ({ itemId: row.itemId, versao: row.versao ?? 0, desconto: choices[row.itemId]!.desconto ?? 0 }))
        cook.mutate(
            { versaoAtual, itens },
            {
                onSuccess: (result) => {
                    toast.success(cookedMessage(result.descontados, result.indisponiveis))
                    onDone()
                },
                onError: (error) => toast.error(apiErrorCode(error) === "PANTRY_CHANGED" || apiErrorCode(error) === "RECIPE_CHANGED" ? apiErrorMessage(error) : apiErrorMessage(error, "Não foi possível descontar da despensa.")),
            },
        )
    }

    return (
        <div className="flex flex-col gap-3">
            {rows.length === 0 ? (
                <p className="text-sm text-muted-foreground">Esta receita não usa itens da despensa. Confirme para marcar como cozinhada.</p>
            ) : (
                <ul className="flex flex-col gap-2">
                    {rows.map((row) => {
                        const choice = choices[row.itemId]!
                        const after = row.quantidadeAtual !== null && choice.checked && choice.desconto !== null ? planCookDiscount(row.quantidadeAtual, choice.desconto).depois : null
                        return (
                            <li key={row.itemId} className={cn("flex flex-col gap-2 rounded-xl border bg-card p-3", row.indisponivel && "opacity-70")}>
                                <div className="flex items-start gap-3">
                                    <button
                                        type="button"
                                        role="checkbox"
                                        aria-checked={choice.checked}
                                        aria-label={`Descontar ${row.nome}`}
                                        disabled={row.indisponivel}
                                        className={cn("-m-2 flex h-11 w-11 shrink-0 items-center justify-center rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50", PRESS_FEEDBACK_CLASS)}
                                        onClick={() => set(row.itemId, { checked: !choice.checked })}
                                    >
                                        <span className={cn("flex h-6 w-6 items-center justify-center rounded-md border transition-colors", choice.checked ? "border-primary bg-primary text-primary-foreground" : "border-input")}>{choice.checked && <Check className="h-4 w-4" aria-hidden />}</span>
                                    </button>
                                    <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                                        <span className="text-sm font-semibold">{row.nome}</span>
                                        <span className="text-xs text-muted-foreground">{row.indisponivel ? "Saiu da despensa: fica fora do desconto." : `Agora: ${row.exibicao}`}</span>
                                        <span className="text-xs text-muted-foreground">Na receita: {row.ingredientes.join(", ")}</span>
                                    </div>
                                </div>
                                {!row.indisponivel && choice.checked && (
                                    <div className="flex flex-wrap items-center gap-2 pl-10">
                                        <label htmlFor={`desconto-${row.itemId}`} className="text-sm">
                                            Descontar
                                        </label>
                                        <DecimalInput id={`desconto-${row.itemId}`} className="h-11 w-24 md:h-9" value={choice.desconto} aria-invalid={choice.desconto === null || choice.desconto < 0 || undefined} onValueChange={(desconto) => set(row.itemId, { desconto })} />
                                        <span className="text-sm text-muted-foreground">{row.embalagem ? packageLabel(row.embalagem, choice.desconto ?? 0) : ""}</span>
                                        {after !== null && <span className={cn("w-full text-xs", after === 0 ? "font-medium text-destructive" : "text-muted-foreground")}>{after === 0 ? "Fica em falta" : `Fica: ${formatPackageFraction(after, row.embalagem)}`}</span>}
                                    </div>
                                )}
                            </li>
                        )
                    })}
                </ul>
            )}
            <Collapse show={invalid}>
                <p role="alert" className="text-xs text-destructive">
                    Informe um desconto de zero ou mais em cada item marcado.
                </p>
            </Collapse>
            <div className="flex flex-col-reverse gap-2 border-t pt-3 sm:flex-row sm:justify-end">
                <Button type="button" className="h-11 md:h-9" disabled={invalid || cook.isPending} onClick={confirm}>
                    {cook.isPending ? <Loader2 className="motion-safe:animate-spin" aria-hidden /> : <CookingPot aria-hidden />}
                    Confirmar
                </Button>
            </div>
        </div>
    )
}

interface CookReviewPanelProps {
    open: boolean
    onOpenChange: (open: boolean) => void
    recipeId: string
    returnFocus: () => HTMLElement | null
}

/**
 * "Cozinhei esta receita": a conferência do que sai da despensa, com o desconto sugerido pelo chef em fração da
 * embalagem, editável (qualquer número ≥ 0) ou desmarcável. Básicos e compras ficam fora. Item alterado no meio: o
 * servidor responde 409, a conferência é relida e os valores voltam ao sugerido.
 */
export function CookReviewPanel({ open, onOpenChange, recipeId, returnFocus }: CookReviewPanelProps) {
    const review = useCookReview(recipeId, open)
    const state = review.isPending ? "carregando" : review.isError ? "erro" : "pronto"
    return (
        <ResponsivePanel open={open} onOpenChange={onOpenChange} title="Cozinhei esta receita" description="Confira o que sai da sua despensa. O saldo nunca fica negativo." returnFocus={returnFocus}>
            <PresenceSwap swapKey={state}>
                {review.isPending ? (
                    <Skeleton className="h-40 w-full" aria-label="Carregando a conferência" />
                ) : review.isError ? (
                    <ErrorState title="Não foi possível carregar a conferência" onRetry={() => void review.refetch()} />
                ) : (
                    <CookRows key={review.dataUpdatedAt} rows={review.data.itens} versaoAtual={review.data.versaoAtual} recipeId={recipeId} onDone={() => onOpenChange(false)} />
                )}
            </PresenceSwap>
        </ResponsivePanel>
    )
}
