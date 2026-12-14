"use client"

import { useEffect, useRef, useState } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import { ArrowLeft, Clock, CookingPot, History, Loader2, MoreVertical, RotateCw, Sparkles, Trash2, Users, Wand2, X } from "lucide-react"
import { toast } from "sonner"
import { ErrorState } from "@/components/feedback/ErrorState"
import { Collapse } from "@/components/motion/Collapse"
import { PresenceSwap } from "@/components/motion/PresenceSwap"
import { PRESS_FEEDBACK_CLASS } from "@/components/motion/presets"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { ConfirmDialog } from "@/components/ui/confirm-dialog"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { Skeleton } from "@/components/ui/skeleton"
import { apiErrorMessage } from "@/lib/api"
import { cn } from "@/lib/utils"
import { resolveAdjust } from "../adjust-sync"
import { RECIPE_MESSAGES, deleteRecipeQuestion } from "../constants"
import { cookedLabel, formatPrepTime, formatServings } from "../format"
import { apiStatus, isGenerationBusy, recipeKeys, useDeleteRecipe, useDiscardGeneration, useRateRecipe, useRecipe, useRecipeGenerations, useRecipeOptions, useRecipesRealtime, useRetryGeneration } from "../hooks/useRecipes"
import type { RecipeDetailDto } from "../types"
import { AdjustPanel } from "./AdjustPanel"
import { ChefUnavailableNotice } from "./ChefUnavailableNotice"
import { CookReviewPanel } from "./CookReviewPanel"
import { RatingStars } from "./RatingStars"
import { RecipeContentView } from "./RecipeContentView"
import { VersionsPanel } from "./VersionsPanel"

/** Ações presas à base (dock em fluxo: o `transform` da casca prenderia um `fixed`). */
export const RECIPE_ACTIONS_DOCK_CLASS = "sticky bottom-4 z-20 mt-auto flex items-center gap-2 rounded-2xl border bg-background/95 p-2 shadow-lg backdrop-blur supports-[backdrop-filter]:bg-background/80"

type Panel = "cozinhar" | "ajustar" | "versoes" | null

/**
 * Uma receita do livro: cabeçalho (título, resumo, porções, tempo, estrelas e "Cozinhada N vezes"), "O que mudou" da
 * versão atual, ingredientes e modo de preparo, e as ações "Cozinhei", "Pedir ajuste", "Versões anteriores" e
 * "Excluir receita". Excluída (em outra aba ou aparelho) ou de outra pessoa: aviso e volta ao livro.
 */
export function RecipeDetailScreen({ userId, id }: { userId: string; id: string }) {
    const router = useRouter()
    useRecipesRealtime(userId)
    const recipe = useRecipe(id)
    const generations = useRecipeGenerations()
    const options = useRecipeOptions()
    const gone = apiStatus(recipe.error) === 404
    useEffect(() => {
        if (!gone) return
        toast.info(RECIPE_MESSAGES.recipeGone)
        router.replace("/receitas")
    }, [gone, router])
    // Receita já carregada continua na tela quando uma RELEITURA falha por motivo transitório (ex.: 503): o erro de
    // carregamento só aparece sem nada carregado. Perda de acesso (401/403) tira o conteúdo da tela, mesmo em cache; o 404
    // continua levando de volta ao livro (`gone`).
    const errorStatus = apiStatus(recipe.error)
    const deniedNow = errorStatus === 401 || errorStatus === 403
    // A perda de acesso vale até uma leitura BEM-SUCEDIDA: uma falha posterior (ex.: 503 ao tentar de novo) não devolve a
    // receita do cache para a tela. O bloqueio fica no cache do TanStack Query junto da consulta (por conta e receita), não
    // no estado do componente: sair e voltar pelo histórico com o mesmo cache continua bloqueado.
    const queryClient = useQueryClient()
    const blockKey = recipeKeys.accessBlock(userId, id)
    const block = useQuery({ queryKey: blockKey, queryFn: () => queryClient.getQueryData<number>(blockKey) ?? null, enabled: false, staleTime: Infinity, gcTime: Infinity })
    useEffect(() => {
        if (deniedNow) queryClient.setQueryData(blockKey, recipe.errorUpdatedAt)
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [deniedNow, recipe.errorUpdatedAt])
    const deniedAt = block.data ?? null
    const denied = deniedNow || (deniedAt !== null && recipe.dataUpdatedAt <= deniedAt)
    const state = gone ? "carregando" : denied ? "sem-acesso" : recipe.data ? "receita" : recipe.isPending ? "carregando" : "erro"
    // O ajuste exibido sai de `resolveAdjust`, pelos horários do SERVIDOR (não pela ordem de chegada ao cache): uma resposta
    // atrasada do detalhe não esconde a falha que a lista já confirmou, e uma lista antiga não esconde a do detalhe. A fonte
    // atrasada é relida (no máximo 2 vezes por divergência, sem ping-pong); se a releitura falhar, a decisão não muda.
    const listedAdjust = generations.data ? (generations.data.find((row) => row.tipo === "ajustar" && row.receitaId === id) ?? null) : undefined
    /**
     * Releitura da lista pedida depois de o detalhe chegar: a invalidação cancela a leitura em andamento, então dados mais
     * novos que os da marca vêm de uma leitura iniciada depois — logo, posterior ao detalhe daquela marca.
     */
    const [listMark, setListMark] = useState<{ list: number; detail: number } | null>(null)
    const listAfterDetail = listMark !== null && listMark.detail === recipe.dataUpdatedAt && generations.dataUpdatedAt > listMark.list
    const sync = recipe.data && listedAdjust !== undefined ? resolveAdjust({ detail: recipe.data.ajuste ?? null, detailReadAt: recipe.data.lidoEm, listed: listedAdjust, listAfterDetail }) : null
    const shown = recipe.data && sync ? { ...recipe.data, ajuste: sync.ajuste } : recipe.data
    const signature = (row: { id: string; status: string; atualizadoEm: string } | null | undefined) => (row ? `${row.id}:${row.status}:${row.atualizadoEm}` : "-")
    const mismatch = sync?.refetch ? `${sync.refetch}|${signature(listedAdjust)}|${signature(recipe.data?.ajuste)}` : null
    const resyncs = useRef(new Map<string, number>())
    useEffect(() => {
        if (!mismatch || !sync?.refetch) return
        const count = resyncs.current.get(mismatch) ?? 0
        if (count >= 2) return
        resyncs.current.set(mismatch, count + 1)
        const mark = { list: generations.dataUpdatedAt, detail: recipe.dataUpdatedAt }
        const refetching = queryClient.invalidateQueries({ queryKey: sync.refetch === "detail" ? recipeKeys.detail(id) : recipeKeys.generations })
        if (sync.refetch === "list") void refetching.then(() => setListMark(mark))
        else void refetching
        // A cada leitura nova de qualquer das duas fontes.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [mismatch, generations.dataUpdatedAt, recipe.dataUpdatedAt])

    return (
        <div className="mx-auto flex min-h-full w-full min-w-0 max-w-3xl flex-1 flex-col gap-5 lg:max-w-5xl" data-testid="recipe-detail">
            <Link href="/receitas" className={cn("-ml-2 inline-flex h-11 w-fit items-center gap-2 rounded-md px-2 text-sm text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring", PRESS_FEEDBACK_CLASS)}>
                <ArrowLeft className="h-4 w-4" aria-hidden />
                Livro de receitas
            </Link>
            <PresenceSwap swapKey={state} className="flex flex-1 flex-col">
                {state === "carregando" ? (
                    <div className="flex flex-col gap-4" aria-label="Carregando a receita">
                        <Skeleton className="h-8 w-2/3" />
                        <Skeleton className="h-4 w-full" />
                        <Skeleton className="h-64 w-full rounded-2xl" />
                    </div>
                ) : state === "sem-acesso" ? (
                    <ErrorState title={RECIPE_MESSAGES.accessLost} onRetry={() => void recipe.refetch()} />
                ) : !recipe.data ? (
                    <ErrorState title="Não foi possível carregar a receita" onRetry={() => void recipe.refetch()} />
                ) : (
                    <RecipeDetail userId={userId} recipe={shown ?? recipe.data} busy={isGenerationBusy(generations.data)} available={options.data ? options.data.disponivel : true} />
                )}
            </PresenceSwap>
        </div>
    )
}

function RecipeDetail({ userId, recipe, busy, available }: { userId: string; recipe: RecipeDetailDto; busy: boolean; available: boolean }) {
    const router = useRouter()
    const [panel, setPanel] = useState<Panel>(null)
    const [confirmDelete, setConfirmDelete] = useState(false)
    const opener = useRef<HTMLElement | null>(null)
    const actionsRef = useRef<HTMLDivElement>(null)
    const rate = useRateRecipe(recipe.id)
    const remove = useDeleteRecipe(recipe.id)
    const retry = useRetryGeneration()
    const discard = useDiscardGeneration()
    const adjusting = recipe.ajuste?.status === "processando"
    const adjustFailed = recipe.ajuste?.status === "erro" ? recipe.ajuste : null
    const cooked = cookedLabel(recipe.cozinhadaVezes, recipe.ultimaVezCozinhada)
    const changed = recipe.versao.origem !== "gerada" && recipe.versao.oQueMudou
    const openPanel = (next: Panel, trigger: HTMLElement | null) => {
        opener.current = trigger
        setPanel(next)
    }
    const returnFocus = () => (opener.current?.isConnected ? opener.current : actionsRef.current)
    const adjustBlocked = !available || busy

    return (
        <div className="flex flex-1 flex-col gap-6">
            <header className="flex flex-col gap-3">
                <h1 className="text-2xl font-bold leading-tight md:text-3xl">{recipe.atual.titulo}</h1>
                {recipe.atual.descricao && <p className="text-base text-muted-foreground">{recipe.atual.descricao}</p>}
                <div className="flex flex-wrap items-center gap-2 text-sm">
                    <span className="inline-flex h-8 items-center gap-1.5 rounded-full bg-primary/10 px-3 font-medium text-primary">
                        <Users className="h-4 w-4" aria-hidden />
                        {formatServings(recipe.atual.porcoes)}
                    </span>
                    <span className="inline-flex h-8 items-center gap-1.5 rounded-full bg-primary/10 px-3 font-medium text-primary">
                        <Clock className="h-4 w-4" aria-hidden />
                        {formatPrepTime(recipe.atual.tempoPreparoMin)}
                    </span>
                    {recipe.restricoes.map((option) => (
                        <span key={option.chave} className="inline-flex h-8 items-center rounded-full border px-3 text-muted-foreground">
                            {option.rotulo}
                        </span>
                    ))}
                </div>
                <div className="-ml-2 flex flex-wrap items-center gap-x-3">
                    <RatingStars value={recipe.nota} disabled={rate.isPending} onRate={(nota) => rate.mutate(nota)} />
                    {cooked && <span className="pl-2 text-sm text-muted-foreground">{cooked}</span>}
                </div>
            </header>

            <Collapse show={adjusting}>
                <Alert variant="info" role="status">
                    <Loader2 className="h-4 w-4 motion-safe:animate-spin" aria-hidden />
                    <AlertDescription>{RECIPE_MESSAGES.adjusting}</AlertDescription>
                </Alert>
            </Collapse>
            <Collapse show={Boolean(adjustFailed)}>
                <Alert variant="destructive" role="alert">
                    <AlertDescription className="flex flex-col gap-2">
                        <span>{RECIPE_MESSAGES.adjustFailed}</span>
                        {adjustFailed?.erro && <span className="text-xs">{adjustFailed.erro}</span>}
                        <span className="flex flex-wrap gap-2">
                            <Button type="button" variant="outline" className="h-11 md:h-9" disabled={retry.isPending || busy || !available} onClick={() => adjustFailed && retry.mutate(adjustFailed.id)}>
                                <RotateCw aria-hidden />
                                Tentar novamente
                            </Button>
                            <Button type="button" variant="ghost" className="h-11 md:h-9" disabled={discard.isPending} onClick={() => adjustFailed && discard.mutate(adjustFailed.id)}>
                                <X aria-hidden />
                                Dispensar
                            </Button>
                        </span>
                    </AlertDescription>
                </Alert>
            </Collapse>
            {!available && <ChefUnavailableNotice />}
            <Collapse show={Boolean(changed)}>
                <div className="flex gap-3 rounded-2xl border border-primary/40 bg-primary/5 p-4" data-testid="o-que-mudou">
                    <Sparkles className="mt-0.5 h-5 w-5 shrink-0 text-primary" aria-hidden />
                    <div className="flex flex-col gap-0.5">
                        <span className="text-sm font-semibold">O que mudou</span>
                        <span className="text-sm">{recipe.versao.oQueMudou}</span>
                    </div>
                </div>
            </Collapse>

            <RecipeContentView key={recipe.versaoAtual} content={recipe.atual} />

            <div ref={actionsRef} tabIndex={-1} className={RECIPE_ACTIONS_DOCK_CLASS} role="toolbar" aria-label="Ações da receita">
                <Button type="button" className={cn("h-11 flex-1", PRESS_FEEDBACK_CLASS)} onClick={(event) => openPanel("cozinhar", event.currentTarget)}>
                    <CookingPot aria-hidden />
                    Cozinhei
                </Button>
                <Button type="button" variant="outline" className={cn("h-11 flex-1", PRESS_FEEDBACK_CLASS)} disabled={adjustBlocked} aria-describedby={busy && available ? "ajuste-bloqueado" : undefined} onClick={(event) => openPanel("ajustar", event.currentTarget)}>
                    <Wand2 aria-hidden />
                    Pedir ajuste
                </Button>
                <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                        <Button type="button" variant="ghost" size="icon" className="h-11 w-11 shrink-0" aria-label="Mais ações">
                            <MoreVertical aria-hidden />
                        </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                        <DropdownMenuItem className="min-h-11 md:min-h-0" onSelect={() => openPanel("versoes", actionsRef.current)}>
                            <History className="mr-2 h-4 w-4" aria-hidden />
                            Versões anteriores ({recipe.versoes.length})
                        </DropdownMenuItem>
                        <DropdownMenuItem className="min-h-11 text-destructive focus:text-destructive md:min-h-0" onSelect={() => setConfirmDelete(true)}>
                            <Trash2 className="mr-2 h-4 w-4" aria-hidden />
                            Excluir receita
                        </DropdownMenuItem>
                    </DropdownMenuContent>
                </DropdownMenu>
            </div>
            {busy && available && (
                <p id="ajuste-bloqueado" className="-mt-4 text-center text-xs text-muted-foreground">
                    {RECIPE_MESSAGES.busyHint}
                </p>
            )}

            <CookReviewPanel open={panel === "cozinhar"} onOpenChange={(open) => !open && setPanel(null)} recipeId={recipe.id} returnFocus={returnFocus} />
            <AdjustPanel open={panel === "ajustar"} onOpenChange={(open) => !open && setPanel(null)} userId={userId} recipeId={recipe.id} versaoAtual={recipe.versaoAtual} returnFocus={returnFocus} />
            <VersionsPanel open={panel === "versoes"} onOpenChange={(open) => !open && setPanel(null)} recipe={recipe} adjusting={adjusting} returnFocus={returnFocus} />
            <ConfirmDialog
                open={confirmDelete}
                onOpenChange={setConfirmDelete}
                title={deleteRecipeQuestion(recipe.titulo)}
                description="As versões e a nota também são apagadas. A despensa não muda."
                confirmLabel="Excluir"
                variant="destructive"
                touch
                pending={remove.isPending}
                onConfirm={() =>
                    remove.mutate(undefined, {
                        onSuccess: () => {
                            setConfirmDelete(false)
                            toast.success("Receita excluída do livro.")
                            router.push("/receitas")
                        },
                        onError: (error) => {
                            setConfirmDelete(false)
                            if (apiStatus(error) === 404) {
                                toast.info(RECIPE_MESSAGES.recipeGone)
                                router.replace("/receitas")
                            } else toast.error(apiErrorMessage(error, "Não foi possível excluir a receita."))
                        },
                    })
                }
            />
        </div>
    )
}
