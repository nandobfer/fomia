"use client"

import { CadastroHeader } from "@/components/list/CadastroHeader"
import { ErrorState } from "@/components/feedback/ErrorState"
import { PresenceSwap } from "@/components/motion/PresenceSwap"
import { tabSwap } from "@/components/motion/presets"
import { Skeleton } from "@/components/ui/skeleton"
import { usePantryAgentAvailability, usePantryCategories, usePantryItems, usePantrySubmission } from "../hooks/usePantry"
import { DeparaPanel } from "./depara/DeparaPanel"
import { PantryList } from "./PantryList"
import { ReviewPanel } from "./ReviewPanel"
import { SubmissionDock } from "./SubmissionDock"

const ALL = { busca: "", categorias: [] }

/** Largura confortável e centralizada (mesma hierarquia em todas as telas; a lista ganha 2 colunas a partir de `lg`). */
export const DESPENSA_CONTAINER_CLASS = "mx-auto flex w-full min-w-0 max-w-3xl flex-col gap-5 lg:max-w-5xl"
/**
 * Conferência: preenche a altura útil da área que rola (`min-h-full` do `<main>` da casca), para a barra de ações
 * (`mt-auto` + `sticky bottom-0`) ficar na base também com poucos itens; com muitos, ela acompanha a rolagem.
 */
export const REVIEW_CONTAINER_CLASS = `${DESPENSA_CONTAINER_CLASS} min-h-full`
/**
 * Lista: a mesma coluna com a altura útil, para o FAB (`SubmissionDock`, `mt-auto` + `sticky bottom-4`) ficar na base da
 * tela também com a lista curta; com a lista longa, ele acompanha a rolagem.
 */
export const LIST_CONTAINER_CLASS = `${DESPENSA_CONTAINER_CLASS} min-h-full flex-1`
/** Etapa (lista ou conferência): coluna com a altura útil, onde o contêiner cresce (`flex-1`). */
export const STEP_CLASS = "flex min-h-full flex-col"

/**
 * Minha despensa (mobile first): Lista → (FAB) Envio → Conferência (ou depara da nota). A tela começa pelo cabeçalho e
 * pela lista (busca e categorias); o envio fica num modal aberto pelo FAB no canto inferior direito (FOM-12). Com o
 * envio em `conferencia`, a conferência (tipo produto ou texto) ou o depara (tipo nota) ocupa a tela (sem cabeçalho,
 * FAB nem lista) até salvar ou descartar.
 * A troca de etapa anima (`tabSwap`, a etapa que sai fica `inert`); dentro de cada etapa, os estados (carregando, erro,
 * conteúdo) trocam com `fadeUp`. As duas etapas são colunas com a altura útil (`min-h-full`) e o contêiner cresce nelas
 * (`flex-1`): a barra da conferência e o FAB ficam na base. O envio (texto, fila de fotos) vive no `SubmissionDock`,
 * montado enquanto a lista aparece: fechar o modal não perde nada.
 */
export function MinhaDespensaScreen({ userId }: { userId: string }) {
    const submission = usePantrySubmission(userId)
    const availability = usePantryAgentAvailability()
    const reviewing = Boolean(submission.data && submission.data.status === "conferencia")
    const existing = usePantryItems(ALL)
    const categories = usePantryCategories()
    const reviewState = existing.isPending ? "carregando" : existing.isError ? "erro" : "conferencia"

    return (
        <PresenceSwap swapKey={reviewing ? "conferencia" : "lista"} variants={tabSwap} className={STEP_CLASS} testId={reviewing ? "step-review" : "step-list"}>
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
                <div className={LIST_CONTAINER_CLASS} data-testid="list-screen">
                    <CadastroHeader title="Minha despensa" description="O que você tem em casa. Os itens entram por um envio lido pela IA e conferido por você." />
                    <PantryList />
                    <SubmissionDock submission={submission} available={availability.data ? availability.data.disponivel : null} />
                </div>
            )}
        </PresenceSwap>
    )
}
