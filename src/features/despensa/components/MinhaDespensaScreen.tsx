"use client"

import { CadastroHeader } from "@/components/list/CadastroHeader"
import { ErrorState } from "@/components/feedback/ErrorState"
import { Collapse } from "@/components/motion/Collapse"
import { PresenceSwap } from "@/components/motion/PresenceSwap"
import { tabSwap } from "@/components/motion/presets"
import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import { usePantryAgentAvailability, usePantryCategories, usePantryItems, usePantrySubmission } from "../hooks/usePantry"
import { DeparaPanel } from "./depara/DeparaPanel"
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
 * Minha despensa (mobile first): Envio → Conferência (ou depara da nota) → Lista. O envio compacto fica no topo, com a
 * lista logo abaixo; com o envio em `conferencia`, a conferência (tipo produto ou texto) ou o depara (tipo nota) ocupa a
 * tela (sem cabeçalho, envio nem lista) até salvar ou descartar.
 * A troca de etapa anima (`tabSwap`, a etapa que sai fica `inert`); dentro de cada etapa, os estados (carregando, erro,
 * conteúdo) trocam com `fadeUp`. A etapa da conferência é uma coluna com a altura útil (`min-h-full`) e o contêiner
 * cresce nela (`flex-1`), para a barra de ações continuar na base. O envio mantém a mesma chave enquanto aparece: nenhuma animação o desmonta (o texto e
 * a fila de fotos vivem nele).
 */
export function MinhaDespensaScreen({ userId }: { userId: string }) {
    const submission = usePantrySubmission(userId)
    const availability = usePantryAgentAvailability()
    const reviewing = Boolean(submission.data && submission.data.status === "conferencia")
    const existing = usePantryItems(ALL)
    const categories = usePantryCategories()
    const reviewState = existing.isPending ? "carregando" : existing.isError ? "erro" : "conferencia"
    const composerState = submission.isPending ? "carregando" : submission.isError && submission.data === undefined ? "erro" : "envio"

    return (
        <PresenceSwap swapKey={reviewing ? "conferencia" : "lista"} variants={tabSwap} className={reviewing ? "flex min-h-full flex-col" : undefined} testId={reviewing ? "step-review" : "step-list"}>
            {reviewing && submission.data ? (
                <div className={`${REVIEW_CONTAINER_CLASS} flex-1`} data-testid="review-screen">
                    <PresenceSwap swapKey={reviewState} className="flex flex-1 flex-col">
                        {existing.isPending ? (
                            <Skeleton className="h-72 w-full" aria-label="Carregando a conferência" />
                        ) : existing.isError ? (
                            <ErrorState title="Não foi possível carregar a conferência" onRetry={() => void existing.refetch()} />
                        ) : submission.data.modo === "nota" ? (
                            <DeparaPanel key={submission.data.id} submission={submission.data} existing={existing.data} categories={categories.data ?? []} />
                        ) : (
                            <ReviewPanel key={submission.data.id} submission={submission.data} existing={existing.data} categories={categories.data ?? []} />
                        )}
                    </PresenceSwap>
                </div>
            ) : (
                <div className={DESPENSA_CONTAINER_CLASS}>
                    <CadastroHeader title="Minha despensa" description="O que você tem em casa. Os itens entram por um envio lido pela IA e conferido por você." />
                    {/* Atualização em segundo plano que falhou não desmonta o envio (o texto digitado só existe nele): só avisa. */}
                    <Collapse show={submission.isRefetchError && submission.data !== undefined} className="-mt-5 pt-5">
                        <div role="status" className="flex flex-col gap-2 rounded-md border border-warning/40 bg-warning/10 px-3 py-2 text-sm sm:flex-row sm:items-center sm:justify-between">
                            <span>Não foi possível atualizar o envio. O que você digitou continua aqui.</span>
                            <Button type="button" size="sm" variant="outline" className="h-11 md:h-8" onClick={() => void submission.refetch()}>
                                Tentar novamente
                            </Button>
                        </div>
                    </Collapse>
                    <PresenceSwap swapKey={composerState}>
                        {composerState === "carregando" ? (
                            <Skeleton className="h-36 w-full" aria-label="Carregando o envio" />
                        ) : composerState === "erro" ? (
                            <ErrorState title="Não foi possível carregar o envio" onRetry={() => void submission.refetch()} />
                        ) : (
                            <SubmissionComposer submission={submission.data ?? null} available={availability.data ? availability.data.disponivel : null} stale={submission.isRefetchError} />
                        )}
                    </PresenceSwap>
                    <PantryList />
                </div>
            )}
        </PresenceSwap>
    )
}
