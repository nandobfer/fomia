"use client"

import type { Ref } from "react"
import { motion } from "framer-motion"
import { Loader2, Plus } from "lucide-react"
import { PRESS_FEEDBACK_CLASS, popIn } from "@/components/motion/presets"
import { cn } from "@/lib/utils"
import { PANTRY_MESSAGES } from "../constants"

export type SubmissionFabIndicator = "lendo" | "andamento" | null

export interface SubmissionFabState {
    indicator: SubmissionFabIndicator
    label: string
}

interface SubmissionFabInput {
    /** Leitura da IA em andamento (o envio em `processando` ou o pedido de leitura saindo). */
    processing: boolean
    /** Texto digitado ou fotos no rascunho. */
    hasContent: boolean
    /** Fotos ainda subindo. */
    uploading: boolean
    /** A última leitura falhou ou não achou nenhum item: o envio espera a pessoa. */
    needsAttention: boolean
}

/** O que o FAB anuncia com o modal fechado: girando na leitura; um ponto com rascunho, fotos subindo ou aviso. */
export function submissionFabState({ processing, hasContent, uploading, needsAttention }: SubmissionFabInput): SubmissionFabState {
    if (processing) return { indicator: "lendo", label: PANTRY_MESSAGES.fabReading }
    if (hasContent || uploading || needsAttention) return { indicator: "andamento", label: PANTRY_MESSAGES.fabInProgress }
    return { indicator: null, label: PANTRY_MESSAGES.fabLabel }
}

/** Mesmo estado neutro para o envio carregando ou com falha no primeiro carregamento. */
export const NEUTRAL_FAB_STATE: SubmissionFabState = { indicator: null, label: PANTRY_MESSAGES.fabLabel }

/** Botão redondo de 56 px na cor primária. */
export const SUBMISSION_FAB_CLASS =
    "pointer-events-auto relative flex h-14 w-14 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-lg outline-none hover:bg-primary/90 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"

interface SubmissionFabProps {
    state: SubmissionFabState
    expanded: boolean
    onOpen: (trigger: HTMLButtonElement) => void
    ref?: Ref<HTMLButtonElement>
}

/** FAB da despensa: abre o modal do envio. Entra com `popIn` e afunda ao toque. */
export function SubmissionFab({ state, expanded, onOpen, ref }: SubmissionFabProps) {
    return (
        <motion.div variants={popIn} initial="hidden" animate="visible" className="pointer-events-none">
            <button ref={ref} type="button" aria-label={state.label} aria-haspopup="dialog" aria-expanded={expanded} data-testid="submission-fab" className={cn(SUBMISSION_FAB_CLASS, PRESS_FEEDBACK_CLASS)} onClick={(event) => onOpen(event.currentTarget)}>
                <Plus className="h-6 w-6" aria-hidden />
                {state.indicator === "lendo" && (
                    <span data-testid="fab-indicator-lendo" className="absolute -right-0.5 -top-0.5 flex h-5 w-5 items-center justify-center rounded-full border-2 border-background bg-card text-primary">
                        <Loader2 className="h-3 w-3 animate-spin motion-reduce:animate-none" aria-hidden />
                    </span>
                )}
                {state.indicator === "andamento" && <span data-testid="fab-indicator-andamento" className="absolute right-0.5 top-0.5 h-3.5 w-3.5 rounded-full border-2 border-background bg-warning" aria-hidden />}
            </button>
        </motion.div>
    )
}
