"use client"

import { CadastroHeader } from "@/components/list/CadastroHeader"
import { ErrorState } from "@/components/feedback/ErrorState"
import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import { usePantryAgentAvailability, usePantryCategories, usePantryItems, usePantrySubmission } from "../hooks/usePantry"
import { PantryList } from "./PantryList"
import { ReviewPanel } from "./ReviewPanel"
import { SubmissionComposer } from "./SubmissionComposer"

const ALL = { busca: "", categorias: [] }

/** Minha despensa: Envio → Conferência → Lista. */
export function MinhaDespensaScreen({ userId }: { userId: string }) {
    const submission = usePantrySubmission(userId)
    const availability = usePantryAgentAvailability()
    const reviewing = submission.data?.status === "conferencia"
    const existing = usePantryItems(ALL)
    const categories = usePantryCategories()

    return (
        <div className="space-y-6">
            <CadastroHeader title="Minha despensa" description="O que você tem em casa. Os itens entram por um envio lido pela IA e conferido por você." />
            {/* Atualização em segundo plano que falhou não desmonta o envio (o texto digitado só existe nele): só avisa. */}
            {submission.isRefetchError && submission.data !== undefined && (
                <div role="status" className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-warning/40 bg-warning/10 px-3 py-2 text-sm">
                    <span>Não foi possível atualizar o envio. O que você digitou continua aqui.</span>
                    <Button type="button" size="sm" variant="outline" onClick={() => void submission.refetch()}>
                        Tentar novamente
                    </Button>
                </div>
            )}
            {submission.isPending ? (
                <Skeleton className="h-72 w-full" aria-label="Carregando o envio" />
            ) : submission.isError && submission.data === undefined ? (
                <ErrorState title="Não foi possível carregar o envio" onRetry={() => void submission.refetch()} />
            ) : reviewing && submission.data ? (
                existing.isPending ? (
                    <Skeleton className="h-72 w-full" aria-label="Carregando a conferência" />
                ) : existing.isError ? (
                    <ErrorState title="Não foi possível carregar a conferência" onRetry={() => void existing.refetch()} />
                ) : (
                    <ReviewPanel key={submission.data.id} submission={submission.data} existing={existing.data} categories={categories.data ?? []} />
                )
            ) : (
                <SubmissionComposer submission={submission.data ?? null} available={availability.data ? availability.data.disponivel : null} stale={submission.isRefetchError} />
            )}
            <PantryList />
        </div>
    )
}
