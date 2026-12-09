"use client"

import { useEffect } from "react"
import axios from "axios"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { toast } from "sonner"
import { api, apiErrorMessage, unwrapApi } from "@/lib/api"
import { userChannel } from "@/lib/pusher/channel-names"
import { acquireChannel, isPusherClientAvailable, releaseChannel } from "@/lib/pusher/client"
import type { ApiResponse } from "@/lib/types/api"
import { PANTRY_SUBMISSION_EVENT, type PantryPhotoKind } from "../constants"
import type { PantryListFilters, ReviewItem, SubmissionRef } from "../schemas"
import type { PantryAgentAvailabilityDto, PantryItemDto, PantrySaveResultDto, PantrySubmissionDto } from "../types"

/** Dados da Minha despensa no navegador (TanStack Query sobre o axios do projeto, sem prefixar `/api`). */

export const pantryKeys = {
    all: ["despensa"] as const,
    items: (filters: PantryListFilters) => ["despensa", "itens", filters.busca, [...filters.categorias].sort().join("|")] as const,
    itemsRoot: ["despensa", "itens"] as const,
    categories: ["despensa", "categorias"] as const,
    submission: ["despensa", "envio"] as const,
    availability: ["despensa", "agente"] as const,
}

const SUBMISSION_POLL_MS = 3000

/** Query string da lista (`categorias` repetido, sem o `[]` do axios). */
export function pantryListQuery(filters: PantryListFilters): string {
    const params = new URLSearchParams()
    if (filters.busca.trim()) params.set("busca", filters.busca.trim())
    for (const categoria of filters.categorias) params.append("categorias", categoria)
    const text = params.toString()
    return text ? `?${text}` : ""
}

export function usePantryItems(filters: PantryListFilters) {
    return useQuery({ queryKey: pantryKeys.items(filters), queryFn: async () => unwrapApi((await api.get<ApiResponse<PantryItemDto[]>>(`/despensa/itens${pantryListQuery(filters)}`)).data) })
}

export function usePantryCategories() {
    return useQuery({ queryKey: pantryKeys.categories, queryFn: async () => unwrapApi((await api.get<ApiResponse<string[]>>("/despensa/categorias")).data) })
}

export function usePantryAgentAvailability() {
    return useQuery({ queryKey: pantryKeys.availability, queryFn: async () => unwrapApi((await api.get<ApiResponse<PantryAgentAvailabilityDto>>("/despensa/agente/disponibilidade")).data) })
}

async function fetchSubmission(): Promise<PantrySubmissionDto | null> {
    const response = (await api.get<ApiResponse<PantrySubmissionDto | null>>("/despensa/envio")).data
    if (!response.success) throw new Error(response.error ?? "Resposta inválida")
    return response.data ?? null
}

/**
 * Envio aberto. O fim da leitura chega pelo Pusher (`private-user-{id}`); sem Pusher, consulta a cada 3 s enquanto o
 * envio estiver em `processando`.
 */
export function usePantrySubmission(userId: string) {
    const queryClient = useQueryClient()
    const realtime = isPusherClientAvailable()
    useEffect(() => {
        if (!realtime) return
        const name = userChannel(userId)
        const channel = acquireChannel(name)
        const refresh = () => void queryClient.invalidateQueries({ queryKey: pantryKeys.submission })
        channel.bind(PANTRY_SUBMISSION_EVENT, refresh)
        return () => {
            channel.unbind(PANTRY_SUBMISSION_EVENT, refresh)
            releaseChannel(name)
        }
    }, [queryClient, realtime, userId])
    return useQuery({
        queryKey: pantryKeys.submission,
        queryFn: fetchSubmission,
        refetchInterval: (query) => (query.state.data?.status === "processando" ? (realtime ? SUBMISSION_POLL_MS * 5 : SUBMISSION_POLL_MS) : false),
    })
}

/**
 * Grava o envio devolvido por uma mutação no cache. Antes cancela a consulta do envio em trânsito: a resposta dela é
 * anterior à mutação e não pode sobrescrever o estado novo (ex.: um GET antigo com `null` depois de o rascunho ser criado).
 */
async function setSubmission(queryClient: ReturnType<typeof useQueryClient>, data: PantrySubmissionDto | null) {
    await queryClient.cancelQueries({ queryKey: pantryKeys.submission })
    queryClient.setQueryData(pantryKeys.submission, data)
}

/** 409 (envio mudou em outra aba, despensa mudou): relê o envio e a lista para a tela mostrar o estado atual. */
function refreshOnConflict(queryClient: ReturnType<typeof useQueryClient>, error: unknown) {
    if (!axios.isAxiosError(error) || error.response?.status !== 409) return
    void queryClient.invalidateQueries({ queryKey: pantryKeys.submission })
    void queryClient.invalidateQueries({ queryKey: pantryKeys.itemsRoot })
}

export function useAddPantryPhoto() {
    const queryClient = useQueryClient()
    return useMutation({
        /** `envioId`: o rascunho que a tela começou (descartado no meio, o servidor recusa em vez de criar outro). */
        mutationFn: async ({ file, tipo, envioId }: { file: File; tipo: PantryPhotoKind; envioId: string | null }) => {
            const form = new FormData()
            form.append("foto", file)
            form.append("tipo", tipo)
            if (envioId) form.append("envioId", envioId)
            return unwrapApi((await api.post<ApiResponse<PantrySubmissionDto>>("/despensa/envio/fotos", form)).data)
        },
        onSuccess: (data) => setSubmission(queryClient, data),
        onError: (error) => {
            toast.error(apiErrorMessage(error, "Não foi possível enviar a foto."))
            refreshOnConflict(queryClient, error)
        },
    })
}

/** Obtém (ou cria) o rascunho a que a fila de fotos vai se prender. */
export function useOpenPantryDraft() {
    const queryClient = useQueryClient()
    return useMutation({
        mutationFn: async () => unwrapApi((await api.post<ApiResponse<PantrySubmissionDto>>("/despensa/envio")).data),
        onSuccess: (data) => setSubmission(queryClient, data),
        onError: (error) => toast.error(`${apiErrorMessage(error, "Não foi possível preparar o envio.")} As fotos selecionadas não foram enviadas; selecione de novo.`),
    })
}

export function useRemovePantryPhoto() {
    const queryClient = useQueryClient()
    return useMutation({
        mutationFn: async (photoId: string) => unwrapApi((await api.delete<ApiResponse<PantrySubmissionDto>>(`/despensa/envio/fotos/${photoId}`)).data),
        onSuccess: (data) => setSubmission(queryClient, data),
        onError: (error) => toast.error(apiErrorMessage(error, "Não foi possível remover a foto.")),
    })
}

export function useReadPantrySubmission() {
    const queryClient = useQueryClient()
    return useMutation({
        mutationFn: async (texto: string) => unwrapApi((await api.post<ApiResponse<PantrySubmissionDto>>("/despensa/envio/ler", { texto })).data),
        onSuccess: (data) => setSubmission(queryClient, data),
        onError: (error) => {
            toast.error(apiErrorMessage(error, "Não foi possível enviar para leitura."))
            void queryClient.invalidateQueries({ queryKey: pantryKeys.availability })
        },
    })
}

export function useCancelPantrySubmission() {
    const queryClient = useQueryClient()
    return useMutation({
        mutationFn: async (ref: SubmissionRef) => {
            await api.delete<ApiResponse<null>>(`/despensa/envio?${new URLSearchParams({ id: ref.id, revisao: String(ref.revisao) })}`)
            return null
        },
        onSuccess: () => setSubmission(queryClient, null),
        onError: (error) => {
            toast.error(apiErrorMessage(error, "Não foi possível cancelar o envio."))
            refreshOnConflict(queryClient, error)
        },
    })
}

export function useSavePantryReview() {
    const queryClient = useQueryClient()
    return useMutation({
        mutationFn: async (input: SubmissionRef & { itens: ReviewItem[] }) => unwrapApi((await api.post<ApiResponse<PantrySaveResultDto>>("/despensa/envio/salvar", input)).data),
        onSuccess: (result) => {
            void setSubmission(queryClient, null)
            toast.success(result.somados ? `Despensa atualizada: ${result.criados} novo(s), ${result.somados} somado(s)` : `Despensa atualizada: ${result.criados} item(ns) novo(s)`)
            void queryClient.invalidateQueries({ queryKey: pantryKeys.itemsRoot })
            void queryClient.invalidateQueries({ queryKey: pantryKeys.categories })
        },
        onError: (error) => {
            toast.error(apiErrorMessage(error, "Não foi possível salvar na despensa."))
            refreshOnConflict(queryClient, error)
        },
    })
}

export function useAdjustPantryQuantity() {
    const queryClient = useQueryClient()
    return useMutation({
        mutationFn: async ({ id, quantidade }: { id: string; quantidade: number }) => unwrapApi((await api.patch<ApiResponse<PantryItemDto>>(`/despensa/itens/${id}`, { quantidade })).data),
        onSuccess: () => {
            toast.success("Quantidade ajustada")
            void queryClient.invalidateQueries({ queryKey: pantryKeys.itemsRoot })
        },
        onError: (error) => toast.error(apiErrorMessage(error, "Não foi possível ajustar a quantidade.")),
    })
}

export function useRemovePantryItem() {
    const queryClient = useQueryClient()
    return useMutation({
        mutationFn: async (id: string) => unwrapApi((await api.delete<ApiResponse<{ id: string }>>(`/despensa/itens/${id}`)).data),
        onSuccess: () => {
            toast.success("Item removido")
            void queryClient.invalidateQueries({ queryKey: pantryKeys.itemsRoot })
            void queryClient.invalidateQueries({ queryKey: pantryKeys.categories })
        },
        onError: (error) => toast.error(apiErrorMessage(error, "Não foi possível remover o item.")),
    })
}
