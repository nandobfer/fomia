"use client"

import { useEffect } from "react"
import axios, { type AxiosProgressEvent } from "axios"
import { keepPreviousData, useMutation, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query"
import { toast } from "sonner"
import { api, apiErrorMessage, unwrapApi } from "@/lib/api"
import { userChannel } from "@/lib/pusher/channel-names"
import { acquireChannel, isPusherClientAvailable, releaseChannel } from "@/lib/pusher/client"
import type { ApiResponse } from "@/lib/types/api"
import { PANTRY_SUBMISSION_EVENT, type PantryPhotoKind } from "../constants"
import type { PantryListFilters, ReviewItem, ScanPhotoFields, SubmissionRef } from "../schemas"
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

/**
 * Item da própria pessoa com este código de barras (escaneador), ou `null`. Sempre vai ao servidor (`staleTime: 0`):
 * um item removido em outra aba nunca volta do cache.
 */
export async function fetchItemByBarcode(queryClient: QueryClient, codigo: string): Promise<PantryItemDto | null> {
    const rows = await queryClient.fetchQuery({
        queryKey: ["despensa", "codigo", codigo],
        staleTime: 0,
        // Nunca pausa esperando a rede: o escaneador avisa a falta de conexão e volta a ler (FOM-9).
        networkMode: "always",
        queryFn: async () => unwrapApi((await api.get<ApiResponse<PantryItemDto[]>>(`/despensa/itens?${new URLSearchParams({ codigo })}`)).data),
    })
    return rows[0] ?? null
}

/**
 * Ao trocar a busca ou o filtro, o resultado anterior continua na tela (`isPlaceholderData`) até chegar o novo: a
 * lista troca item a item, animada, em vez de piscar o skeleton. O skeleton fica só para a primeira carga.
 */
export function usePantryItems(filters: PantryListFilters) {
    return useQuery({
        queryKey: pantryKeys.items(filters),
        queryFn: async () => unwrapApi((await api.get<ApiResponse<PantryItemDto[]>>(`/despensa/itens${pantryListQuery(filters)}`)).data),
        placeholderData: keepPreviousData,
    })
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
        queryFn: () => fetchOrderedSubmission(queryClient),
        refetchInterval: (query) => (query.state.data?.status === "processando" ? (realtime ? SUBMISSION_POLL_MS * 5 : SUBMISSION_POLL_MS) : false),
    })
}

/**
 * Ordem entre leituras do envio (GET) e respostas de mutações, por um contador que sobe a cada GET iniciado e a cada
 * mutação enviada ou gravada no cache. Uma resposta só entra no cache se nada que comprovadamente a sucede já entrou;
 * quando a ordem é ambígua (as duas requisições se cruzaram no servidor), relê o envio em vez de adivinhar. Nenhuma consulta é cancelada:
 * a leitura disparada pelo fim da IA nunca é perdida por causa de uma mutação atrasada.
 */
interface SubmissionOrder {
    seq: number
    /** Momento (na ordem) em que a resposta de uma mutação entrou no cache por último. */
    lastWriteAt: number
    /** Início do GET cuja resposta entrou por último. */
    lastFetchApplied: number
}
const orders = new WeakMap<QueryClient, SubmissionOrder>()
function orderOf(queryClient: QueryClient): SubmissionOrder {
    let order = orders.get(queryClient)
    if (!order) {
        order = { seq: 0, lastWriteAt: 0, lastFetchApplied: 0 }
        orders.set(queryClient, order)
    }
    return order
}

const MAX_SUBMISSION_REFETCHES = 3

/**
 * GET do envio. Se a resposta de alguma mutação entrou no cache enquanto ele estava em trânsito, o servidor pode tê-lo
 * lido antes dela (ex.: o GET ainda lê a conferência que o DELETE acabou de descartar): relê antes de publicar.
 */
async function fetchOrderedSubmission(queryClient: QueryClient): Promise<PantrySubmissionDto | null> {
    const order = orderOf(queryClient)
    for (let attempt = 1; ; attempt += 1) {
        const started = ++order.seq
        const data = await fetchSubmission()
        if (order.lastWriteAt > started && attempt < MAX_SUBMISSION_REFETCHES && !confirmsCache(queryClient, data)) continue
        order.lastFetchApplied = Math.max(order.lastFetchApplied, started)
        return data
    }
}

/**
 * A leitura confirma o que a mutação gravou: mesmo envio, em revisão igual ou mais nova. Não há ambiguidade, então
 * publica sem reler (reler à toa pode falhar e desmontar o formulário). Envio diferente ou cache vazio (descarte):
 * ambíguo, relê.
 */
function confirmsCache(queryClient: QueryClient, data: PantrySubmissionDto | null): boolean {
    const current = queryClient.getQueryData<PantrySubmissionDto | null>(pantryKeys.submission)
    return Boolean(current && data && current.id === data.id && data.revisao >= current.revisao)
}

/** Marca o envio de uma mutação do envio (`onMutate`): a posição dela na ordem das requisições. */
const markSent = (queryClient: QueryClient) => ({ seq: ++orderOf(queryClient).seq })

/**
 * Grava no cache o envio devolvido por uma mutação enviada em `sent`. Não grava sobre uma leitura iniciada depois do
 * envio da mutação (a ordem no servidor é ambígua: relê) nem sobre uma revisão mais nova do mesmo envio.
 */
function setSubmission(queryClient: QueryClient, data: PantrySubmissionDto | null, sent: { seq: number } | undefined) {
    const order = orderOf(queryClient)
    const seq = sent?.seq ?? ++order.seq
    if (seq < order.lastFetchApplied) {
        void queryClient.invalidateQueries({ queryKey: pantryKeys.submission })
        return
    }
    const current = queryClient.getQueryData<PantrySubmissionDto | null>(pantryKeys.submission)
    if (current && data && current.id === data.id && current.revisao > data.revisao) return
    order.lastWriteAt = ++order.seq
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
        /**
         * `envioId`: o rascunho que a tela começou (descartado no meio, o servidor recusa em vez de criar outro).
         * `onProgress`: fração já enviada (0 a 1), para o percentual da miniatura.
         */
        mutationFn: async ({ file, tipo, envioId, onProgress, scan }: { file: File; tipo: PantryPhotoKind; envioId: string | null; onProgress?: (fraction: number) => void; scan?: ScanPhotoFields | null }) => {
            const form = new FormData()
            form.append("foto", file)
            form.append("tipo", tipo)
            if (envioId) form.append("envioId", envioId)
            // Foto do produto escaneado (escaneador): o código e o papel (embalagem ou rótulo).
            if (scan) {
                form.append("codigoEscaneado", scan.codigoEscaneado)
                form.append("papel", scan.papel)
            }
            const config = onProgress ? { onUploadProgress: (event: AxiosProgressEvent) => onProgress(event.total ? event.loaded / event.total : (event.progress ?? 0)) } : undefined
            return unwrapApi((await api.post<ApiResponse<PantrySubmissionDto>>("/despensa/envio/fotos", form, config)).data)
        },
        onMutate: () => markSent(queryClient),
        onSuccess: (data, _input, sent) => setSubmission(queryClient, data, sent),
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
        onMutate: () => markSent(queryClient),
        onSuccess: (data, _input, sent) => setSubmission(queryClient, data, sent),
        onError: (error) => toast.error(`${apiErrorMessage(error, "Não foi possível preparar o envio.")} As fotos selecionadas não foram enviadas; selecione de novo.`),
    })
}

export function useRemovePantryPhoto() {
    const queryClient = useQueryClient()
    return useMutation({
        mutationFn: async (photoId: string) => unwrapApi((await api.delete<ApiResponse<PantrySubmissionDto>>(`/despensa/envio/fotos/${photoId}`)).data),
        onMutate: () => markSent(queryClient),
        onSuccess: (data, _input, sent) => setSubmission(queryClient, data, sent),
        onError: (error) => toast.error(apiErrorMessage(error, "Não foi possível remover a foto.")),
    })
}

export function useReadPantrySubmission() {
    const queryClient = useQueryClient()
    return useMutation({
        /** `id`/`revisao`: o envio que a tela mostrava (nulos sem envio); mudou em outra aba, o servidor responde 409. */
        mutationFn: async (input: { texto: string; id: string | null; revisao: number | null }) => unwrapApi((await api.post<ApiResponse<PantrySubmissionDto>>("/despensa/envio/ler", input)).data),
        onMutate: () => markSent(queryClient),
        onSuccess: (data, _input, sent) => setSubmission(queryClient, data, sent),
        onError: (error) => {
            toast.error(apiErrorMessage(error, "Não foi possível enviar para leitura."))
            void queryClient.invalidateQueries({ queryKey: pantryKeys.availability })
            refreshOnConflict(queryClient, error)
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
        onMutate: () => markSent(queryClient),
        onSuccess: (_data, _input, sent) => setSubmission(queryClient, null, sent),
        onError: (error) => {
            toast.error(apiErrorMessage(error, "Não foi possível cancelar o envio."))
            refreshOnConflict(queryClient, error)
        },
    })
}

/** Aviso padrão da conferência salva. */
export const defaultSaveToast = (result: PantrySaveResultDto) => (result.somados ? `Despensa atualizada: ${result.criados} novo(s), ${result.somados} somado(s)` : `Despensa atualizada: ${result.criados} item(ns) novo(s)`)

/** `successToast`: aviso próprio de quem salva (ex.: o escaneador, "Arroz adicionado à despensa"). */
export function useSavePantryReview(options: { successToast?: (result: PantrySaveResultDto, itens: readonly ReviewItem[]) => string } = {}) {
    const queryClient = useQueryClient()
    return useMutation({
        mutationFn: async (input: SubmissionRef & { itens: ReviewItem[]; escaneado?: string | null }) => unwrapApi((await api.post<ApiResponse<PantrySaveResultDto>>("/despensa/envio/salvar", input)).data),
        onMutate: () => markSent(queryClient),
        onSuccess: (result, input, sent) => {
            setSubmission(queryClient, null, sent)
            toast.success(options.successToast ? options.successToast(result, input.itens) : defaultSaveToast(result))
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
        mutationFn: async ({ id, quantidade }: { id: string; quantidade: number }) => unwrapApi((await api.patch<ApiResponse<PantryItemDto>>(`/despensa/itens/${id}`, { quantidadeEmbalagens: quantidade })).data),
        onSuccess: () => {
            toast.success("Quantidade ajustada")
            void queryClient.invalidateQueries({ queryKey: pantryKeys.itemsRoot })
        },
        onError: (error) => toast.error(apiErrorMessage(error, "Não foi possível ajustar a quantidade.")),
    })
}

/** Soma embalagens a um item salvo (escaneador). Os avisos ficam com quem chama (o 404 fecha o painel). */
export function useAddPantryPackages() {
    const queryClient = useQueryClient()
    return useMutation({
        mutationFn: async ({ id, embalagens, codigo }: { id: string; embalagens: number; codigo: string }) => unwrapApi((await api.post<ApiResponse<PantryItemDto>>(`/despensa/itens/${id}/adicionar`, { embalagens, codigo })).data),
        onSuccess: () => void queryClient.invalidateQueries({ queryKey: pantryKeys.itemsRoot }),
    })
}

/** Descarta só as fotos do produto escaneado do envio mostrado (`DELETE /despensa/envio/escaneado`). */
export function useDiscardScannedProduct() {
    const queryClient = useQueryClient()
    return useMutation({
        mutationFn: async (ref: SubmissionRef) => unwrapApi((await api.delete<ApiResponse<PantrySubmissionDto>>(`/despensa/envio/escaneado?${new URLSearchParams({ id: ref.id, revisao: String(ref.revisao) })}`)).data),
        onMutate: () => markSent(queryClient),
        onSuccess: (data, _input, sent) => setSubmission(queryClient, data, sent),
        onError: (error) => {
            toast.error(apiErrorMessage(error, "Não foi possível descartar as fotos."))
            refreshOnConflict(queryClient, error)
        },
    })
}

/**
 * Grava o item devolvido nas listas em cache ANTES de reler: um painel aberto entre a resposta e a releitura copia a
 * linha já com a capa nova (o painel guarda uma cópia do item e não acompanha a lista).
 */
function setItemInLists(queryClient: QueryClient, item: PantryItemDto) {
    queryClient.setQueriesData<PantryItemDto[]>({ queryKey: pantryKeys.itemsRoot }, (rows) => (Array.isArray(rows) ? rows.map((row) => (row.id === item.id ? newerPantryItem(row, item) : row)) : rows))
}

/**
 * A cópia mais recente do item pela `versao` (sobe a cada gravação no servidor; o `updatedAt` pode empatar no mesmo
 * milissegundo): uma resposta atrasada (ex.: a foto gravada antes de um ajuste de quantidade já relido) nunca
 * substitui dados mais novos. Versão igual é o mesmo estado gravado: fica `incoming`.
 */
export function newerPantryItem(current: PantryItemDto, incoming: PantryItemDto): PantryItemDto {
    return (incoming.versao ?? 0) >= (current.versao ?? 0) ? incoming : current
}

/**
 * O item mais recente entre a linha tocada e todas as listas em cache (pelo id): a linha pode ser de um resultado
 * provisório (`keepPreviousData` enquanto o filtro novo carrega), que não recebe as atualizações do cache.
 */
export function latestPantryItem(queryClient: QueryClient, item: PantryItemDto): PantryItemDto {
    return queryClient
        .getQueriesData<PantryItemDto[]>({ queryKey: pantryKeys.itemsRoot })
        .flatMap(([, rows]) => (Array.isArray(rows) ? rows.filter((row) => row.id === item.id) : []))
        .reduce(newerPantryItem, item)
}

/** Chave das mutations de foto do item: um painel reaberto acha o envio ainda em andamento do mesmo item. */
export const pantryItemPhotoMutationKey = ["despensa", "item-foto"] as const

/**
 * Foto nova do item salvo (vira a capa). Os avisos de erro ficam com quem chama (o painel mostra "Tentar de novo" com o
 * mesmo arquivo; o 404 fecha o painel). `onProgress`: fração já enviada (0 a 1).
 *
 * `onItemChange` fica nas opções da mutation (não no `mutate`): roda mesmo se o painel que começou o envio foi fechado,
 * então o painel reaberto no meio do envio recebe a capa nova.
 */
export function useAddPantryItemPhoto(options: { onItemChange?: (item: PantryItemDto) => void } = {}) {
    const queryClient = useQueryClient()
    return useMutation({
        mutationKey: pantryItemPhotoMutationKey,
        mutationFn: async ({ id, file, onProgress }: { id: string; file: File; onProgress?: (fraction: number) => void }) => {
            const form = new FormData()
            form.append("foto", file)
            const config = onProgress ? { onUploadProgress: (event: AxiosProgressEvent) => onProgress(event.total ? event.loaded / event.total : (event.progress ?? 0)) } : undefined
            return unwrapApi((await api.post<ApiResponse<PantryItemDto>>(`/despensa/itens/${id}/fotos`, form, config)).data)
        },
        onSuccess: (item) => {
            toast.success("Foto atualizada")
            setItemInLists(queryClient, item)
            options.onItemChange?.(item)
            void queryClient.invalidateQueries({ queryKey: pantryKeys.itemsRoot })
        },
    })
}

/** Remove a capa do item salvo (a próxima foto vira a capa). Os avisos de erro ficam com quem chama. */
export function useRemovePantryItemPhoto() {
    const queryClient = useQueryClient()
    return useMutation({
        mutationFn: async ({ id, fotoId }: { id: string; fotoId: string }) => unwrapApi((await api.delete<ApiResponse<PantryItemDto>>(`/despensa/itens/${id}/fotos/${fotoId}`)).data),
        onSuccess: (item) => {
            toast.success("Foto removida")
            setItemInLists(queryClient, item)
            void queryClient.invalidateQueries({ queryKey: pantryKeys.itemsRoot })
        },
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
