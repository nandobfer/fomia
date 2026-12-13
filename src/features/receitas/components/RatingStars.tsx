"use client"

import { Star } from "lucide-react"
import { PRESS_FEEDBACK_CLASS } from "@/components/motion/presets"
import { cn } from "@/lib/utils"

const STARS = [1, 2, 3, 4, 5] as const

/** Cinco estrelas como icon buttons de 44 px ("Avaliar com N estrelas"); a nota atual marca as estrelas cheias. */
export function RatingStars({ value, onRate, disabled }: { value: number | null; onRate: (nota: number) => void; disabled?: boolean }) {
    return (
        <div role="group" aria-label="Avaliação" className="flex items-center">
            {STARS.map((nota) => {
                const full = value !== null && nota <= value
                return (
                    <button
                        key={nota}
                        type="button"
                        className={cn("flex h-11 w-11 items-center justify-center rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50", PRESS_FEEDBACK_CLASS)}
                        aria-label={`Avaliar com ${nota} ${nota === 1 ? "estrela" : "estrelas"}`}
                        aria-pressed={value === nota}
                        disabled={disabled}
                        onClick={() => onRate(nota)}
                    >
                        <Star className={cn("h-6 w-6 transition-colors", full ? "fill-primary text-primary" : "text-muted-foreground")} aria-hidden />
                    </button>
                )
            })}
        </div>
    )
}

/** Estrelas só de leitura (card do livro). */
export function RatingDisplay({ value }: { value: number | null }) {
    if (value === null) return <span className="text-xs text-muted-foreground">Sem nota</span>
    return (
        <span className="flex items-center gap-0.5" role="img" aria-label={`Nota ${value} de 5`}>
            {STARS.map((nota) => (
                <Star key={nota} className={cn("h-3.5 w-3.5", nota <= value ? "fill-primary text-primary" : "text-muted-foreground/50")} aria-hidden />
            ))}
        </span>
    )
}
