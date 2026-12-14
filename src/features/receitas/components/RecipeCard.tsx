"use client"

import Link from "next/link"
import { ChefHat, Clock, Loader2, RotateCw, Trash2, TriangleAlert, Users } from "lucide-react"
import { PRESS_FEEDBACK_CLASS } from "@/components/motion/presets"
import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"
import { RECIPE_MESSAGES } from "../constants"
import { cookedLabel, formatPrepTime, formatRecipeDate, formatServings } from "../format"
import type { RecipeCardDto, RecipeGenerationDto } from "../types"
import { RatingDisplay } from "./RatingStars"

const CARD_CLASS = "flex h-full flex-col gap-2 rounded-2xl border bg-card p-4 text-left shadow-sm"

/** Card de uma receita do livro: título, data, porções, tempo, nota e "Cozinhada N vezes". */
export function RecipeCard({ recipe }: { recipe: RecipeCardDto }) {
    const cooked = cookedLabel(recipe.cozinhadaVezes, recipe.ultimaVezCozinhada)
    return (
        <Link href={`/receitas/${recipe.id}`} className={cn(CARD_CLASS, "transition-colors hover:border-primary/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring", PRESS_FEEDBACK_CLASS)}>
            <span className="line-clamp-2 text-base font-semibold leading-snug">{recipe.titulo}</span>
            {recipe.descricao && <span className="line-clamp-2 text-sm text-muted-foreground">{recipe.descricao}</span>}
            <span className="mt-auto flex flex-wrap items-center gap-x-3 gap-y-1 pt-1 text-xs text-muted-foreground">
                <span>{formatRecipeDate(recipe.createdAt)}</span>
                <span className="inline-flex items-center gap-1">
                    <Users className="h-3.5 w-3.5" aria-hidden />
                    {formatServings(recipe.porcoes)}
                </span>
                <span className="inline-flex items-center gap-1">
                    <Clock className="h-3.5 w-3.5" aria-hidden />
                    {formatPrepTime(recipe.tempoPreparoMin)}
                </span>
            </span>
            <span className="flex flex-wrap items-center justify-between gap-2">
                <RatingDisplay value={recipe.nota} />
                {cooked && <span className="text-xs text-muted-foreground">{cooked}</span>}
            </span>
        </Link>
    )
}

interface GenerationCardProps {
    generation: RecipeGenerationDto
    onRetry: () => void
    onDiscard: () => void
    pending?: boolean
    /** Outra geração em andamento: "Tentar novamente" espera. */
    busy?: boolean
}

/** Pedido no livro: "Gerando…" ou "Não foi possível gerar" com "Tentar novamente" e "Descartar" (não é receita). */
export function GenerationCard({ generation, onRetry, onDiscard, pending, busy }: GenerationCardProps) {
    const what = generation.pedido.texto || "Escolha do chef a partir da despensa"
    if (generation.status === "processando")
        return (
            <div className={cn(CARD_CLASS, "border-dashed border-primary/50 bg-primary/5")} role="status" aria-live="polite">
                <span className="flex items-center gap-2 text-sm font-semibold text-primary">
                    <ChefHat className="h-5 w-5 motion-safe:animate-pulse" aria-hidden />
                    {RECIPE_MESSAGES.generating}
                </span>
                <span className="line-clamp-2 text-sm text-muted-foreground">{what}</span>
                <span className="mt-auto text-xs text-muted-foreground">{formatServings(generation.pedido.porcoes)}</span>
            </div>
        )
    return (
        <div className={cn(CARD_CLASS, "border-destructive/40")} role="alert">
            <span className="flex items-center gap-2 text-sm font-semibold text-destructive">
                <TriangleAlert className="h-5 w-5" aria-hidden />
                {RECIPE_MESSAGES.cannotGenerate}
            </span>
            <span className="line-clamp-2 text-sm text-muted-foreground">{what}</span>
            {generation.erro && <span className="text-xs text-muted-foreground">{generation.erro}</span>}
            <span className="mt-auto flex flex-wrap gap-2 pt-1">
                <Button type="button" variant="outline" className="h-11 flex-1 md:h-9" disabled={pending || busy} onClick={onRetry}>
                    {pending ? <Loader2 className="motion-safe:animate-spin" aria-hidden /> : <RotateCw aria-hidden />}
                    Tentar novamente
                </Button>
                <Button type="button" variant="ghost" className="h-11 flex-1 md:h-9" disabled={pending} onClick={onDiscard}>
                    <Trash2 aria-hidden />
                    Descartar
                </Button>
            </span>
        </div>
    )
}
