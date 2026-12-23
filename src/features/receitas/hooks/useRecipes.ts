"use client"

import { useEffect, useRef } from "react"
import { keepPreviousData, useInfiniteQuery, useMutation, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query"
import { toast } from "sonner"
import { api, apiErrorMessage, unwrapApi } from "@/lib/api"
import { trackProductEvent } from "@/lib/observability/umami"
import { userChannel } from "@/lib/pusher/channel-names"
import { acquireChannel, isPusherClientAvailable, releaseChannel } from "@/lib/pusher/client"
import type { ApiResponse } from "@/lib/types/api"
import { RECIPE_CHANGED_EVENT, RECIPE_GENERATION_EVENT, recipeReadyMessage } from "../constants"
import type { CookInput, RecipeListFilters, RecipeRequestInput } from "../schemas"
import type { CookResultDto, CookReviewDto, RecipeCardDto, RecipeChangedEventDto, RecipeDetailDto, RecipeGenerationDto, RecipeGenerationEventDto, RecipeListDto, RecipeOptionsDto, RecipeVersionDto } from "../types"

/** Dados das Receitas no navegador (TanStack Query sobre o axios do projeto, sem prefixar `/api`). */

export type BookFilters = Omit<RecipeListFilters, "pagina">

export const recipeKeys = {
    all: ["receitas"] as const,
    options: ["receitas", "opcoes"] as const,
    generations: ["receitas", "geracoes"] as const,
    listRoot: ["receitas", "livro"] as const,
    list: (filters: BookFilters) => ["receitas", "livro", filters.busca.trim(), filters.ordem, filters.nota, [...filters.restricoes].sort().join("|")] as const,
    detailRoot: ["receitas", "receita"] as const,
    detail: (id: string) => ["receitas", "receita", id] as const,
    version: (id: string, numero: number) => ["receitas", "receita", id, "versao", numero] as const,
    cook: (id: string) => ["receitas", "receita", id, "cozinhar"] as const,
    /**
     * Bloqueio por perda de acesso (401/403) do detalhe, por conta e receita: o `errorUpdatedAt` da negação. Fora do
     * prefixo `receitas` para nenhuma invalidação ou remoção do módulo apagá-lo antes de uma leitura autorizada.
     */
    accessBlock: (userId: string, id: string) => ["receitas-acesso", userId, id] as const,
}

const POLL_MS = 3000

/** Query string do livro (`restricoes` repetido). */
export function recipeListQuery(filters: BookFilters, pagina: number): string {
    const params = new URLSearchParams()
    if (filters.busca.trim()) params.set("busca", filters.busca.trim())
    if (filters.ordem !== "recentes") params.set("ordem", filters.ordem)
    if (filters.nota !== "qualquer") params.set("nota", filters.nota)
    for (const chave of filters.restricoes) params.append("restricoes", chave)
    if (pagina) params.set("pagina", String(pagina))
    const text = params.toString()
    return text ? `?${text}` : ""
}

export function useRecipeOptions() {
    return useQuery({ queryKey: recipeKeys.options, queryFn: async () => unwrapApi((await api.get<ApiResponse<RecipeOptionsDto>>("/receitas/opcoes")).data) })
}

const hasProcessing = (rows: readonly RecipeGenerationDto[] | undefined) => Boolean(rows?.some((row) => row.status === "processando"))

/**
 * Pedidos ao chef. Sem Pusher, consulta a cada 3 s enquanto há um em andamento (com Pusher, a cada 15 s, só como rede de
 * segurança); quando um pedido em andamento some da lista (virou receita ou versão) ou passa a `erro`, o livro e a receita
 * são relidos.
 */
export function useRecipeGenerations() {
    const queryClient = useQueryClient()
    const realtime = isPusherClientAvailable()
    const query = useQuery({
        queryKey: recipeKeys.generations,
        queryFn: async () => unwrapApi((await api.get<ApiResponse<RecipeGenerationDto[]>>("/receitas/geracoes")).data),
        refetchInterval: (state) => (hasProcessing(state.state.data) ? (realtime ? POLL_MS * 5 : POLL_MS) : false),
    })
    const previous = useRef<RecipeGenerationDto[] | undefined>(undefined)
    useEffect(() => {
        const before = previous.current
        previous.current = query.data
        if (!before || !query.data) return
        // Terminou: o pedido em andamento sumiu (virou receita ou versão) ou passou a `erro` (o detalhe precisa trocar o
        // aviso "ajustando" pelo de falha, com "Tentar novamente", mesmo sem o evento do Pusher).
        const finished = before.filter((row) => row.status === "processando" && !query.data!.some((next) => next.id === row.id && next.status === "processando"))
        if (!finished.length) return
        void queryClient.invalidateQueries({ queryKey: recipeKeys.listRoot })
        for (const row of finished) if (row.receitaId) void queryClient.invalidateQueries({ queryKey: recipeKeys.detail(row.receitaId) })
    }, [query.data, queryClient])
    return query
}

export const isGenerationBusy = (rows: readonly RecipeGenerationDto[] | undefined) => hasProcessing(rows)

/** Livro com rolagem infinita (24 por página); ao trocar busca ou filtro, o resultado anterior fica na tela esmaecido. */
export function useRecipeBook(filters: BookFilters) {
    return useInfiniteQuery({
        queryKey: recipeKeys.list(filters),
        initialPageParam: 0,
        queryFn: async ({ pageParam }) => unwrapApi((await api.get<ApiResponse<RecipeListDto>>(`/receitas${recipeListQuery(filters, pageParam)}`)).data),
        getNextPageParam: (last) => last.proximaPagina ?? undefined,
        placeholderData: keepPreviousData,
    })
}

export function useRecipe(id: string) {
    return useQuery({ queryKey: recipeKeys.detail(id), queryFn: async () => unwrapApi((await api.get<ApiResponse<RecipeDetailDto>>(`/receitas/${id}`)).data), retry: (count, error) => ![401, 403, 404].includes(apiStatus(error) ?? 0) && count < 2 })
}

export function useRecipeVersion(id: string, numero: number | null) {
    return useQuery({
        queryKey: recipeKeys.version(id, numero ?? 0),
        enabled: numero !== null,
        queryFn: async () => unwrapApi((await api.get<ApiResponse<RecipeVersionDto>>(`/receitas/${id}/versoes/${numero}`)).data),
    })
}

export function useCookReview(id: string, enabled: boolean) {
    // Sem releitura ao voltar à aba: a conferência remonta com os valores sugeridos a cada leitura nova.
    return useQuery({ queryKey: recipeKeys.cook(id), enabled, staleTime: 0, refetchOnWindowFocus: false, queryFn: async () => unwrapApi((await api.get<ApiResponse<CookReviewDto>>(`/receitas/${id}/cozinhar`)).data) })
}

/** Status HTTP de um erro do axios (ou `null`). */
export function apiStatus(error: unknown): number | null {
    const status = (error as { response?: { status?: unknown } } | null)?.response?.status
    return typeof status === "number" ? status : null
}

/** Receita pronta: aviso com o título e "Abrir" (a receita é lida para o título). */
async function announceReady(queryClient: QueryClient, receitaId: string, open: (id: string) => void) {
    try {
        const recipe = await queryClient.fetchQuery({ queryKey: recipeKeys.detail(receitaId), queryFn: async () => unwrapApi((await api.get<ApiResponse<RecipeDetailDto>>(`/receitas/${receitaId}`)).data) })
        toast.success(recipeReadyMessage(recipe.titulo), { action: { label: "Abrir", onClick: () => open(receitaId) } })
    } catch {
        // A receita sumiu entre o aviso e a leitura (excluída em outra aba): nada a anunciar.
    }
}

/**
 * Tempo real das Receitas (`private-user-{id}`): fim de uma geração ou ajuste e mudanças feitas em outra aba. Receita
 * nova anuncia "Receita pronta" (com "Abrir") só quando `announce` liga (a tela do livro).
 */
export function useRecipesRealtime(userId: string, options: { announce?: boolean; onOpen?: (id: string) => void } = {}) {
    const queryClient = useQueryClient()
    const realtime = isPusherClientAvailable()
    const { announce = false, onOpen } = options
    const openRef = useRef(onOpen)
    useEffect(() => {
        openRef.current = onOpen
    }, [onOpen])
    useEffect(() => {
        if (!realtime) return
        const name = userChannel(userId)
        const channel = acquireChannel(name)
        const onGeneration = (payload?: RecipeGenerationEventDto) => {
            const previous = queryClient.getQueryData<RecipeGenerationDto[]>(recipeKeys.generations)
            const tipo = previous?.find((row) => row.id === payload?.id)?.tipo
            void queryClient.invalidateQueries({ queryKey: recipeKeys.generations })
            void queryClient.invalidateQueries({ queryKey: recipeKeys.listRoot })
            if (payload?.receitaId) void queryClient.invalidateQueries({ queryKey: recipeKeys.detail(payload.receitaId) })
            if (announce && payload?.status === "pronta" && payload.receitaId && tipo !== "ajustar") void announceReady(queryClient, payload.receitaId, (id) => openRef.current?.(id))
        }
        const onChanged = (payload?: RecipeChangedEventDto) => {
            void queryClient.invalidateQueries({ queryKey: recipeKeys.listRoot })
            if (payload?.id) void queryClient.invalidateQueries({ queryKey: recipeKeys.detail(payload.id) })
        }
        channel.bind(RECIPE_GENERATION_EVENT, onGeneration)
        channel.bind(RECIPE_CHANGED_EVENT, onChanged)
        return () => {
            channel.unbind(RECIPE_GENERATION_EVENT, onGeneration)
            channel.unbind(RECIPE_CHANGED_EVENT, onChanged)
            releaseChannel(name)
        }
    }, [announce, queryClient, realtime, userId])
}

const addGeneration = (queryClient: QueryClient, generation: RecipeGenerationDto) =>
    queryClient.setQueryData<RecipeGenerationDto[]>(recipeKeys.generations, (current) => [generation, ...(current ?? []).filter((row) => row.id !== generation.id)])

export function useCreateRecipe() {
    const queryClient = useQueryClient()
    return useMutation({
        mutationFn: async (input: RecipeRequestInput) => unwrapApi((await api.post<ApiResponse<RecipeGenerationDto>>("/receitas/geracoes", input)).data),
        onSuccess: (generation) => {
            trackProductEvent("receita-solicitada")
            addGeneration(queryClient, generation)
            void queryClient.invalidateQueries({ queryKey: recipeKeys.options })
        },
        onError: (error) => {
            toast.error(apiErrorMessage(error, "Não foi possível enviar o pedido ao chef."))
            void queryClient.invalidateQueries({ queryKey: recipeKeys.generations })
            void queryClient.invalidateQueries({ queryKey: recipeKeys.options })
        },
    })
}

export function useRetryGeneration() {
    const queryClient = useQueryClient()
    return useMutation({
        mutationFn: async (id: string) => unwrapApi((await api.post<ApiResponse<RecipeGenerationDto>>(`/receitas/geracoes/${id}/tentar`)).data),
        onSuccess: (generation) => {
            addGeneration(queryClient, generation)
            if (generation.receitaId) void queryClient.invalidateQueries({ queryKey: recipeKeys.detail(generation.receitaId) })
        },
        onError: (error) => {
            toast.error(apiErrorMessage(error, "Não foi possível tentar de novo."))
            void queryClient.invalidateQueries({ queryKey: recipeKeys.generations })
        },
    })
}

export function useDiscardGeneration() {
    const queryClient = useQueryClient()
    return useMutation({
        mutationFn: async (id: string) => unwrapApi((await api.delete<ApiResponse<{ id: string }>>(`/receitas/geracoes/${id}`)).data),
        onSuccess: ({ id }) => {
            queryClient.setQueryData<RecipeGenerationDto[]>(recipeKeys.generations, (current) => (current ?? []).filter((row) => row.id !== id))
            void queryClient.invalidateQueries({ queryKey: recipeKeys.detailRoot })
        },
        onError: (error) => {
            toast.error(apiErrorMessage(error, "Não foi possível descartar o pedido."))
            void queryClient.invalidateQueries({ queryKey: recipeKeys.generations })
        },
    })
}

/** Erros dos pedidos sobre uma receita: 409 relê a receita; o chamador decide o resto. */
function invalidateRecipe(queryClient: QueryClient, id: string) {
    void queryClient.invalidateQueries({ queryKey: recipeKeys.detail(id) })
    void queryClient.invalidateQueries({ queryKey: recipeKeys.listRoot })
}

export function useAdjustRecipe(id: string) {
    const queryClient = useQueryClient()
    return useMutation({
        mutationFn: async (input: { texto: string; versaoAtual: number }) => unwrapApi((await api.post<ApiResponse<RecipeGenerationDto>>(`/receitas/${id}/ajustes`, input)).data),
        onSuccess: (generation) => {
            trackProductEvent("receita-ajuste-solicitado")
            addGeneration(queryClient, generation)
            void queryClient.invalidateQueries({ queryKey: recipeKeys.detail(id) })
        },
        onError: () => {
            invalidateRecipe(queryClient, id)
            void queryClient.invalidateQueries({ queryKey: recipeKeys.generations })
        },
    })
}

export function useRestoreVersion(id: string) {
    const queryClient = useQueryClient()
    return useMutation({
        mutationFn: async (input: { numero: number; versaoAtual: number }) => unwrapApi((await api.post<ApiResponse<RecipeDetailDto>>(`/receitas/${id}/versoes/${input.numero}/restaurar`, { versaoAtual: input.versaoAtual })).data),
        onSuccess: (detail) => {
            queryClient.setQueryData(recipeKeys.detail(id), detail)
            void queryClient.invalidateQueries({ queryKey: recipeKeys.listRoot })
        },
        onError: () => invalidateRecipe(queryClient, id),
    })
}

export function useDeleteRecipe(id: string) {
    const queryClient = useQueryClient()
    return useMutation({
        mutationFn: async () => unwrapApi((await api.delete<ApiResponse<{ id: string }>>(`/receitas/${id}`)).data),
        onSuccess: () => {
            queryClient.removeQueries({ queryKey: recipeKeys.detail(id) })
            void queryClient.invalidateQueries({ queryKey: recipeKeys.listRoot })
        },
    })
}

export function useRateRecipe(id: string) {
    const queryClient = useQueryClient()
    return useMutation({
        mutationFn: async (nota: number) => unwrapApi((await api.put<ApiResponse<RecipeCardDto>>(`/receitas/${id}/nota`, { nota })).data),
        onMutate: async (nota) => {
            const previous = queryClient.getQueryData<RecipeDetailDto>(recipeKeys.detail(id))
            if (previous) queryClient.setQueryData<RecipeDetailDto>(recipeKeys.detail(id), { ...previous, nota })
            return { previous }
        },
        onError: (error, _nota, context) => {
            if (context?.previous) queryClient.setQueryData(recipeKeys.detail(id), context.previous)
            toast.error(apiErrorMessage(error, "Não foi possível salvar a nota."))
            invalidateRecipe(queryClient, id)
        },
        onSuccess: () => void queryClient.invalidateQueries({ queryKey: recipeKeys.listRoot }),
    })
}

export function useCookRecipe(id: string) {
    const queryClient = useQueryClient()
    return useMutation({
        mutationFn: async (input: CookInput) => unwrapApi((await api.post<ApiResponse<CookResultDto>>(`/receitas/${id}/cozinhar`, input)).data),
        onSuccess: () => {
            trackProductEvent("receita-cozinhada")
            invalidateRecipe(queryClient, id)
            void queryClient.invalidateQueries({ queryKey: ["despensa"] })
        },
        onError: () => {
            // Conflito (despensa ou receita mudou): a conferência e a receita são relidas e a pessoa confirma de novo.
            void queryClient.invalidateQueries({ queryKey: recipeKeys.cook(id) })
            void queryClient.invalidateQueries({ queryKey: recipeKeys.detail(id) })
            void queryClient.invalidateQueries({ queryKey: ["despensa"] })
        },
    })
}
