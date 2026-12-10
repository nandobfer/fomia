"use client"

import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { useState } from "react"

/** Cliente do app (exportado para os testes usarem os mesmos padrões). */
export function createAppQueryClient(): QueryClient {
    return new QueryClient({
        defaultOptions: {
            queries: {
                staleTime: 60 * 1000,
                gcTime: 5 * 60 * 1000,
                retry: 3,
                retryDelay: (attemptIndex) => Math.min(1000 * 2 ** attemptIndex, 30000),
                refetchOnWindowFocus: false,
                refetchOnMount: true,
            },
            mutations: {
                // Mutação não repete: escrita não é idempotente.
                retry: 0,
                // Sem rede, a mutação roda e falha na hora com o aviso de conexão (`apiErrorMessage`), em vez de ficar
                // pausada sem aviso (modo `online` do TanStack) e ser gravada sozinha quando a rede voltar (FOM-9).
                networkMode: "always",
            },
        },
    })
}

export function QueryProvider({ children }: { children: React.ReactNode }) {
    const [queryClient] = useState(createAppQueryClient)

    return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
}
