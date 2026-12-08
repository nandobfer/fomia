"use client"

import { useEffect } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { toast } from "sonner"
import { api, apiErrorMessage, unwrapApi } from "@/lib/api"
import { appChannel } from "@/lib/pusher/channel-names"
import { acquireChannel, isPusherClientAvailable, releaseChannel } from "@/lib/pusher/client"
import type { ApiResponse } from "@/lib/types/api"
import { USERS_UPDATED_EVENT } from "../constants"
import type { UserUpdateInput } from "../schemas"
import type { UserDto } from "../types"

/** Contas de acesso (Administração › Usuários). */

export const usersKey = ["users"] as const

export function useUsers() {
    return useQuery({ queryKey: usersKey, queryFn: async () => unwrapApi((await api.get<ApiResponse<UserDto[]>>("/users")).data) })
}

/** Edita a conta com resposta otimista (ativar/desativar aparece na hora) e reversão em caso de falha. */
export function useUpdateUser() {
    const queryClient = useQueryClient()
    return useMutation({
        mutationFn: async ({ id, input }: { id: string; input: UserUpdateInput }) => unwrapApi((await api.patch<ApiResponse<UserDto>>(`/users/${id}`, input)).data),
        onMutate: async ({ id, input }) => {
            await queryClient.cancelQueries({ queryKey: usersKey })
            const previous = queryClient.getQueryData<UserDto[]>(usersKey)
            queryClient.setQueryData<UserDto[]>(usersKey, (list) => list?.map((user) => (user.id === id ? { ...user, ...input } : user)))
            return { previous }
        },
        onError: (error, _vars, context) => {
            if (context?.previous) queryClient.setQueryData(usersKey, context.previous)
            toast.error(apiErrorMessage(error, "Não foi possível salvar a conta"))
        },
        onSuccess: () => toast.success("Conta salva"),
        onSettled: () => void queryClient.invalidateQueries({ queryKey: usersKey }),
    })
}

/** Conta alterada em outra tela: relê a lista. */
export function useUsersRealtime() {
    const queryClient = useQueryClient()
    useEffect(() => {
        if (!isPusherClientAvailable()) return
        const name = appChannel()
        const channel = acquireChannel(name)
        const refresh = () => void queryClient.invalidateQueries({ queryKey: usersKey })
        channel.bind(USERS_UPDATED_EVENT, refresh)
        return () => {
            channel.unbind(USERS_UPDATED_EVENT, refresh)
            releaseChannel(name)
        }
    }, [queryClient])
}
