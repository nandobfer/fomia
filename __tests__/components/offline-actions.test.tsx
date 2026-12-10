/**
 * @vitest-environment happy-dom
 */
import { afterEach, describe, expect, it, vi } from "vitest"
import { act, cleanup, renderHook, waitFor } from "@testing-library/react"
import { onlineManager, QueryClientProvider, useMutation } from "@tanstack/react-query"
import { AxiosError } from "axios"
import type { ReactNode } from "react"
import { createAppQueryClient } from "@/lib/react-query/QueryProvider"
import { apiErrorMessage, OFFLINE_ERROR_MESSAGE } from "@/lib/api"

/**
 * Ação sem rede (FOM-9) com o QueryClient real do app: a mutação não fica pausada esperando a rede (modo `online` do
 * TanStack); falha na hora com o aviso de conexão e não é gravada sozinha quando a rede volta.
 */

const setNavigatorOnline = (value: boolean) => Object.defineProperty(navigator, "onLine", { configurable: true, get: () => value })

afterEach(() => {
    cleanup()
    onlineManager.setOnline(true)
    setNavigatorOnline(true)
})

describe("ações sem conexão", () => {
    it("offline: a escrita roda, falha com o aviso e não se repete ao reconectar", async () => {
        setNavigatorOnline(false)
        onlineManager.setOnline(false)
        const write = vi.fn(async () => {
            throw new AxiosError("Network Error", "ERR_NETWORK")
        })
        const onError = vi.fn((error: unknown) => apiErrorMessage(error, "Não foi possível salvar na despensa."))
        const client = createAppQueryClient()
        const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>
        const { result } = renderHook(() => useMutation({ mutationFn: write, onError }), { wrapper })

        act(() => result.current.mutate())
        await waitFor(() => expect(result.current.isError).toBe(true))
        expect(result.current.isPaused).toBe(false)
        expect(onError.mock.results[0]?.value).toBe(OFFLINE_ERROR_MESSAGE)

        setNavigatorOnline(true)
        await act(async () => onlineManager.setOnline(true))
        await act(async () => new Promise((resolve) => setTimeout(resolve, 20)))
        expect(write).toHaveBeenCalledTimes(1)
    })
})
