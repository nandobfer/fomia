"use client"

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import type { MyLegalDto } from "@nandobfer/integracoes/termos"
import { api, unwrapApi } from "@/lib/api"
import type { ApiResponse } from "@/lib/types/api"

/** Situação da conta diante dos termos vigentes e o aceite (tela de aceite obrigatório). */

export const myLegalKey = ["me", "termos"] as const

export function useMyLegal() {
    return useQuery({ queryKey: myLegalKey, queryFn: async () => unwrapApi((await api.get<ApiResponse<MyLegalDto>>("/me/termos")).data) })
}

export function useAcceptLegal() {
    const queryClient = useQueryClient()
    return useMutation({
        mutationFn: async (versao: number) => unwrapApi((await api.post<ApiResponse<{ versao: number; aceitoEm: string }>>("/me/termos/aceite", { versao })).data),
        onSuccess: () => void queryClient.invalidateQueries({ queryKey: myLegalKey }),
    })
}
