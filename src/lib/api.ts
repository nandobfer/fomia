import axios, { type AxiosInstance } from "axios"
import { withBasePath } from "@/lib/base-path"
import type { ApiResponse } from "@/lib/types/api"

/**
 * Cliente HTTP do navegador. `baseURL` é `/api` (com o subcaminho público, se houver): chame os
 * endpoints SEM prefixar `/api` (`api.get('/acme/campaigns')`).
 *
 * Sem `Content-Type` fixo: o axios já manda `application/json` para objetos, e um `FormData` precisa sair como
 * multipart (o navegador monta o boundary). Com `application/json` fixo, o axios converte o `FormData` em JSON e o
 * arquivo some (`{"file":{}}`), quebrando todo upload (ex.: logos do Tema).
 */
const api: AxiosInstance = axios.create({
    baseURL: withBasePath("/api"),
})

export default api
export { api }

/** Sem internet no aparelho (`navigator.onLine === false`). */
export const OFFLINE_ERROR_MESSAGE = "Sem conexão com a internet. Confira sua rede e tente de novo."
/** O pedido não chegou ao servidor (rede instável, servidor fora do ar), com o aparelho conectado. */
export const NETWORK_ERROR_MESSAGE = "Não foi possível falar com o FomIA. Confira sua internet e tente de novo."

/** O aparelho está sem internet (`navigator.onLine === false`). */
export const isDeviceOffline = () => typeof navigator !== "undefined" && navigator.onLine === false

/** Mensagem de rede quando o pedido não teve resposta (e não foi cancelado); `null` para os demais erros. */
export function networkErrorMessage(error: unknown): string | null {
    if (!axios.isAxiosError(error) || error.response || error.code === "ERR_CANCELED") return null
    return isDeviceOffline() ? OFFLINE_ERROR_MESSAGE : NETWORK_ERROR_MESSAGE
}

/**
 * Extrai a mensagem pt-BR de erro de uma resposta `ApiResponse`. Sem resposta (offline, rede caída), a mensagem de
 * conexão (FOM-9) no lugar do texto genérico.
 */
export function apiErrorMessage(error: unknown, fallback = "Não foi possível concluir a ação."): string {
    if (axios.isAxiosError(error)) {
        const data = error.response?.data as { error?: string } | undefined
        if (data?.error) return data.error
        const network = networkErrorMessage(error)
        if (network) return network
    }
    return fallback
}

/** Código de erro (`code`) de uma resposta `ApiResponse`, quando houver. */
export function apiErrorCode(error: unknown): string | null {
    if (!axios.isAxiosError(error)) return null
    const data = error.response?.data as { code?: string } | undefined
    return data?.code ?? null
}

/** Dados de uma resposta `ApiResponse` bem-sucedida; lança com a mensagem pt-BR caso contrário. */
export function unwrapApi<T>(response: ApiResponse<T>): T {
    if (!response.success || response.data === undefined) throw new Error(response.error ?? "Resposta inválida")
    return response.data
}
