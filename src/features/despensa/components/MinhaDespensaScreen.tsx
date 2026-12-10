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

/** Largura confortável e centralizada (mesma hierarquia em todas as telas; a lista ganha 2 colunas a partir de `lg`). */
export const DESPENSA_CONTAINER_CLASS = "mx-auto flex w-full min-w-0 max-w-3xl flex-col gap-5 lg:max-w-5xl"
/**
 * Conferência: preenche a altura útil da área que rola (`min-h-full` do `<main>` da casca), para a barra de ações
 * (`mt-auto` + `sticky bottom-0`) ficar na base também com poucos itens; com muitos, ela acompanha a rolagem.
 */
export const REVIEW_CONTAINER_CLASS = `${DESPENSA_CONTAINER_CLASS} min-h-full`

/**
 * Minha despensa (mobile first): Envio → Conferência → Lista. O envio compacto fica no topo, com a lista logo abaixo;
 * com o envio em `conferencia`, a conferência ocupa a tela (sem cabeçalho, envio nem lista) até salvar ou descartar.
 */
export function MinhaDespensaScreen({ userId }: { userId: string }) {
    const submission = usePantrySubmission(userId)
    const availability = usePantryAgentAvailability()
    const reviewing = submission.data?.status === "conferencia"
    const existing = usePantryItems(ALL)
    const categories = usePantryCategories()

    if (reviewing && submission.data)
        return (
            <div className={REVIEW_CONTAINER_CLASS} data-testid="review-screen">
                {existing.isPending ? (
                    <Skeleton className="h-72 w-full" aria-label="Carregando a conferência" />
                ) : existing.isError ? (
                    <ErrorState title="Não foi possível carregar a conferência" onRetry={() => void existing.refetch()} />
                ) : (
                    <ReviewPanel key={submission.data.id} submission={submission.data} existing={existing.data} categories={categories.data ?? []} />
                )}
            </div>
        )

    return (
        <div className={DESPENSA_CONTAINER_CLASS}>
            <CadastroHeader title="Minha despensa" description="O que você tem em casa. Os itens entram por um envio lido pela IA e conferido por você." />
            {/* Atualização em segundo plano que falhou não desmonta o envio (o texto digitado só existe nele): só avisa. */}
            {submission.isRefetchError && submission.data !== undefined && (
                <div role="status" className="flex flex-col gap-2 rounded-md border border-warning/40 bg-warning/10 px-3 py-2 text-sm sm:flex-row sm:items-center sm:justify-between">
                    <span>Não foi possível atualizar o envio. O que você digitou continua aqui.</span>
                    <Button type="button" size="sm" variant="outline" className="h-11 md:h-8" onClick={() => void submission.refetch()}>
                        Tentar novamente
                    </Button>
                </div>
            )}
            {submission.isPending ? (
                <Skeleton className="h-36 w-full" aria-label="Carregando o envio" />
            ) : submission.isError && submission.data === undefined ? (
                <ErrorState title="Não foi possível carregar o envio" onRetry={() => void submission.refetch()} />
            ) : (
                <SubmissionComposer submission={submission.data ?? null} available={availability.data ? availability.data.disponivel : null} stale={submission.isRefetchError} />
            )}
            <PantryList />
        </div>
    )
}
