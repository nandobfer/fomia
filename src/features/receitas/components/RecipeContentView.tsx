"use client"

import { useState } from "react"
import { Check } from "lucide-react"
import { TextSwap } from "@/components/motion/PresenceSwap"
import { PRESS_FEEDBACK_CLASS } from "@/components/motion/presets"
import { cn } from "@/lib/utils"
import { INGREDIENT_ORIGIN_LABELS, type IngredientOrigin } from "../constants"
import { expiryLabel, todayIso } from "../expiry"
import { formatIngredientAmount } from "../format"
import type { RecipeContent, RecipeIngredient } from "../types"

const ORIGIN_CLASS: Record<IngredientOrigin, string> = {
    despensa: "border-primary/40 bg-primary/10 text-primary",
    basico: "border-border bg-muted text-muted-foreground",
    comprar: "border-warning/60 bg-warning/15 text-yellow-800 dark:text-yellow-300",
}

export function OriginBadge({ origem }: { origem: IngredientOrigin }) {
    return <span className={cn("inline-flex h-5 shrink-0 items-center rounded-full border px-2 text-[11px] font-medium", ORIGIN_CLASS[origem])}>{INGREDIENT_ORIGIN_LABELS[origem]}</span>
}

/** Resumo dos ingredientes: "6 ingredientes · 2 para comprar". */
export function ingredientsSummary(ingredientes: readonly RecipeIngredient[]): string {
    const comprar = ingredientes.filter((row) => row.origem === "comprar").length
    const base = `${ingredientes.length} ${ingredientes.length === 1 ? "ingrediente" : "ingredientes"}`
    return comprar ? `${base} · ${comprar} para comprar` : base
}

interface RecipeContentViewProps {
    content: RecipeContent
    /** Versão anterior (somente leitura): sem marcar ingredientes separados nem passos feitos. */
    readOnly?: boolean
    /** Hoje (`AAAA-MM-DD`), para "vence em N dias". */
    today?: string
}

/**
 * Ingredientes (quantidade e medida em destaque, selo de origem e "vence em N dias") e o modo de preparo em passos
 * numerados. Na receita atual, tocar marca o ingrediente como separado e o passo como feito (só nesta visita).
 */
export function RecipeContentView({ content, readOnly, today = todayIso() }: RecipeContentViewProps) {
    const [separated, setSeparated] = useState<ReadonlySet<string>>(new Set())
    const [done, setDone] = useState<ReadonlySet<number>>(new Set())
    const toggle = <T,>(set: ReadonlySet<T>, value: T) => {
        const next = new Set(set)
        if (next.has(value)) next.delete(value)
        else next.add(value)
        return next
    }

    return (
        <div className="grid gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] lg:items-start">
            <section aria-labelledby="receita-ingredientes" className="flex flex-col gap-3">
                <div className="flex items-baseline justify-between gap-2">
                    <h2 id="receita-ingredientes" className="text-lg font-semibold">
                        Ingredientes
                    </h2>
                    <span className="text-sm text-muted-foreground">
                        <TextSwap value={ingredientsSummary(content.ingredientes)} />
                    </span>
                </div>
                <ul className="flex flex-col divide-y rounded-2xl border bg-card">
                    {content.ingredientes.map((ingredient) => {
                        const checked = separated.has(ingredient.id)
                        const expiry = ingredient.origem === "despensa" ? expiryLabel(ingredient.validade, today) : null
                        const body = (
                            <>
                                {!readOnly && (
                                    <span className={cn("flex h-6 w-6 shrink-0 items-center justify-center rounded-full border transition-colors", checked ? "border-primary bg-primary text-primary-foreground" : "border-input")} aria-hidden>
                                        {checked && <Check className="h-4 w-4" />}
                                    </span>
                                )}
                                <span className={cn("flex min-w-0 flex-1 flex-col gap-1", checked && "opacity-60")}>
                                    <span className="text-sm">
                                        <span className="font-semibold">{formatIngredientAmount(ingredient)}</span> <span className={cn(checked && "line-through")}>{ingredient.nome}</span>
                                    </span>
                                    <span className="flex flex-wrap items-center gap-1.5">
                                        <OriginBadge origem={ingredient.origem} />
                                        {expiry && <span className="text-[11px] font-medium text-yellow-700 dark:text-yellow-400">{expiry}</span>}
                                    </span>
                                </span>
                            </>
                        )
                        return (
                            <li key={ingredient.id}>
                                {readOnly ? (
                                    <div className="flex min-h-14 items-center gap-3 px-4 py-2.5">{body}</div>
                                ) : (
                                    <button type="button" role="checkbox" aria-checked={checked} className={cn("flex min-h-14 w-full items-center gap-3 px-4 py-2.5 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring", PRESS_FEEDBACK_CLASS)} onClick={() => setSeparated((current) => toggle(current, ingredient.id))}>
                                        {body}
                                    </button>
                                )}
                            </li>
                        )
                    })}
                </ul>
            </section>
            <section aria-labelledby="receita-preparo" className="flex flex-col gap-3">
                <h2 id="receita-preparo" className="text-lg font-semibold">
                    Modo de preparo
                </h2>
                <ol className="flex flex-col gap-3">
                    {content.passos.map((step) => {
                        const finished = done.has(step.numero)
                        const body = (
                            <>
                                <span className={cn("flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-base font-bold transition-colors", finished ? "bg-primary text-primary-foreground" : "bg-primary/10 text-primary")} aria-hidden>
                                    {finished ? <Check className="h-5 w-5" /> : step.numero}
                                </span>
                                <span className={cn("min-w-0 flex-1 pt-1.5 text-sm leading-relaxed", finished && "text-muted-foreground")}>
                                    <span className="sr-only">Passo {step.numero}: </span>
                                    {step.texto}
                                </span>
                            </>
                        )
                        return (
                            <li key={step.numero}>
                                {readOnly ? (
                                    <div className="flex gap-3 rounded-2xl border bg-card p-4">{body}</div>
                                ) : (
                                    <button type="button" aria-pressed={finished} className={cn("flex w-full gap-3 rounded-2xl border bg-card p-4 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring", PRESS_FEEDBACK_CLASS)} onClick={() => setDone((current) => toggle(current, step.numero))}>
                                        {body}
                                    </button>
                                )}
                            </li>
                        )
                    })}
                </ol>
            </section>
        </div>
    )
}
