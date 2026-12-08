"use client"

import { useEffect } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { toast } from "sonner"
import { api, apiErrorMessage, unwrapApi } from "@/lib/api"
import { appChannel } from "@/lib/pusher/channel-names"
import { acquireChannel, isPusherClientAvailable, releaseChannel } from "@/lib/pusher/client"
import type { ApiResponse } from "@/lib/types/api"
import { ROLES_UPDATED_EVENT } from "../constants"
import type { RoleInput } from "../schemas"
import type { RoleDto } from "../types"

/** Perfis de acesso (Administração › Perfis). */

export const rolesKey = ["roles"] as const

export function useRoles() {
    return useQuery({ queryKey: rolesKey, queryFn: async () => unwrapApi((await api.get<ApiResponse<RoleDto[]>>("/roles")).data) })
}

export function useSaveRole() {
    const queryClient = useQueryClient()
    return useMutation({
        mutationFn: async ({ id, input }: { id: string | null; input: RoleInput }) =>
            unwrapApi((id ? await api.patch<ApiResponse<RoleDto>>(`/roles/${id}`, input) : await api.post<ApiResponse<RoleDto>>("/roles", input)).data),
        onSuccess: (_role, { id }) => {
            toast.success(id ? "Perfil salvo" : "Perfil criado")
            void queryClient.invalidateQueries({ queryKey: rolesKey })
        },
        onError: (error) => toast.error(apiErrorMessage(error, "Não foi possível salvar o perfil")),
    })
}

export function useDeleteRole() {
    const queryClient = useQueryClient()
    return useMutation({
        mutationFn: async (id: string) => unwrapApi((await api.delete<ApiResponse<{ excluido: boolean }>>(`/roles/${id}`)).data),
        onSuccess: () => {
            toast.success("Perfil excluído")
            void queryClient.invalidateQueries({ queryKey: rolesKey })
        },
        onError: (error) => toast.error(apiErrorMessage(error, "Não foi possível excluir o perfil")),
    })
}

/** Perfil alterado em outra tela: relê a lista. */
export function useRolesRealtime() {
    const queryClient = useQueryClient()
    useEffect(() => {
        if (!isPusherClientAvailable()) return
        const name = appChannel()
        const channel = acquireChannel(name)
        const refresh = () => void queryClient.invalidateQueries({ queryKey: rolesKey })
        channel.bind(ROLES_UPDATED_EVENT, refresh)
        return () => {
            channel.unbind(ROLES_UPDATED_EVENT, refresh)
            releaseChannel(name)
        }
    }, [queryClient])
}
