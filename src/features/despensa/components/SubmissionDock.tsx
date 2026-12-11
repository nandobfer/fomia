"use client"

import { useCallback, useRef, useState } from "react"
import { useIsPresent } from "framer-motion"
import { ErrorState } from "@/components/feedback/ErrorState"
import { PresenceSwap } from "@/components/motion/PresenceSwap"
import { ResponsivePanel } from "@/components/ui/responsive-panel"
import { Skeleton } from "@/components/ui/skeleton"
import { useCloseOnBack } from "@/hooks/useCloseOnBack"
import { PANTRY_MESSAGES } from "../constants"
import type { PantrySubmissionDto } from "../types"
import { NEUTRAL_FAB_STATE, SubmissionFab } from "./SubmissionFab"
import { SubmissionComposer } from "./SubmissionComposer"

/**
 * Lugar do FAB: no fim da etapa da lista (coluna com a altura útil), empurrado para a base (`mt-auto`) e preso a ela
 * ao rolar (`sticky bottom-4`). Não é `fixed`: o `motion.main` da casca anima com `transform`, que prenderia um `fixed`
 * ao `main`. A área segura (barra de gestos, lateral) já vem do padding da casca (`SAFE_AREA_PADDING` do `AppShell`) e
 * não é somada de novo. Ocupa altura própria no fim: rolando até o fim, o último item fica acima do FAB. Só o botão
 * recebe toque (`pointer-events-none` no dock).
 */
export const SUBMISSION_DOCK_CLASS = "pointer-events-none sticky bottom-4 z-20 mt-auto flex justify-end"

interface SubmissionDockProps {
    /** Consulta do envio (`usePantrySubmission`). */
    submission: { data: PantrySubmissionDto | null | undefined; isPending: boolean; isError: boolean; isRefetchError: boolean; refetch: () => unknown }
    /** `null` enquanto a disponibilidade do agente carrega. */
    available: boolean | null
}

/**
 * FAB + modal do envio. Guarda o `open` (também fechado pelo voltar do aparelho, `useCloseOnBack`) e o FAB para o
 * retorno do foco. Saindo da tela (a etapa da lista dá lugar à conferência), o modal fecha junto (`useIsPresent`), para
 * não ficar por cima da conferência. Carregando ou com falha no primeiro carregamento, o modal mostra o skeleton ou o
 * erro com "Tentar novamente".
 */
export function SubmissionDock({ submission, available }: SubmissionDockProps) {
    const present = useIsPresent()
    const [openState, setOpenState] = useState(false)
    const open = openState && present
    const fabRef = useRef<HTMLButtonElement>(null)
    /** Camada interna do envio (a confirmação de descarte) que trata o voltar antes do modal. */
    const backInterceptRef = useRef<(() => boolean) | null>(null)
    const close = useCallback(() => {
        if (backInterceptRef.current?.()) return false
        setOpenState(false)
    }, [])
    useCloseOnBack(open, close)
    const state = submission.isPending ? "carregando" : submission.isError && submission.data === undefined ? "erro" : "envio"

    return (
        <div className={SUBMISSION_DOCK_CLASS} data-testid="submission-dock" data-state={state}>
            {state === "envio" ? (
                <SubmissionComposer submission={submission.data ?? null} available={available} stale={submission.isRefetchError} onRefresh={() => void submission.refetch()} open={open} onOpenChange={setOpenState} fabRef={fabRef} backInterceptRef={backInterceptRef} />
            ) : (
                <>
                    <SubmissionFab ref={fabRef} state={NEUTRAL_FAB_STATE} expanded={open} onOpen={() => setOpenState(true)} />
                    <ResponsivePanel open={open} onOpenChange={setOpenState} title={PANTRY_MESSAGES.composerTitle} returnFocus={() => fabRef.current}>
                        <PresenceSwap swapKey={state}>
                            {state === "carregando" ? <Skeleton className="h-36 w-full" aria-label="Carregando o envio" /> : <ErrorState title="Não foi possível carregar o envio" onRetry={() => void submission.refetch()} />}
                        </PresenceSwap>
                    </ResponsivePanel>
                </>
            )}
        </div>
    )
}
