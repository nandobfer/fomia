"use client"

import { useCallback } from "react"
import { useRouter } from "next/navigation"
import { CadastroHeader } from "@/components/list/CadastroHeader"
import { ErrorState } from "@/components/feedback/ErrorState"
import { PresenceSwap } from "@/components/motion/PresenceSwap"
import { Skeleton } from "@/components/ui/skeleton"
import { isGenerationBusy, useRecipeGenerations, useRecipeOptions, useRecipesRealtime } from "../hooks/useRecipes"
import { ChefUnavailableNotice } from "./ChefUnavailableNotice"
import { RecipeBook } from "./RecipeBook"
import { RecipeComposer } from "./RecipeComposer"

/** Largura confortável e centralizada, como a despensa. */
export const RECEITAS_CONTAINER_CLASS = "mx-auto flex w-full min-w-0 max-w-3xl flex-col gap-5 lg:max-w-5xl"

/**
 * Receitas (mobile first): o pedido ao Agente Chef no topo e o livro de receitas abaixo. Com o agente indisponível, o
 * livro continua funcionando e o pedido fica desabilitado com o aviso. A receita pronta chega em tempo real.
 */
export function ReceitasScreen({ userId }: { userId: string }) {
    const router = useRouter()
    const open = useCallback((id: string) => router.push(`/receitas/${id}`), [router])
    useRecipesRealtime(userId, { announce: true, onOpen: open })
    const options = useRecipeOptions()
    const generations = useRecipeGenerations()
    const busy = isGenerationBusy(generations.data)
    const state = options.isPending ? "carregando" : options.isError ? "erro" : "pronto"

    return (
        <div className={`${RECEITAS_CONTAINER_CLASS} pb-6`} data-testid="receitas-screen">
            <CadastroHeader title="Receitas" description="Peça uma receita ao Agente Chef a partir da sua despensa e guarde as suas no livro." />
            <PresenceSwap swapKey={state}>
                {options.isPending ? (
                    <Skeleton className="h-44 w-full rounded-2xl" aria-label="Carregando o pedido de receita" />
                ) : options.isError ? (
                    <ErrorState title="Não foi possível carregar o pedido de receita" onRetry={() => void options.refetch()} />
                ) : (
                    <div className="flex flex-col gap-3">
                        {!options.data.disponivel && <ChefUnavailableNotice />}
                        <RecipeComposer userId={userId} restricoes={options.data.restricoes} preferencias={options.data.preferencias} available={options.data.disponivel} busy={busy} />
                    </div>
                )}
            </PresenceSwap>
            <RecipeBook restricoes={options.data?.restricoes ?? []} generations={generations.data ?? []} />
        </div>
    )
}
