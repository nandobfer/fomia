"use client"

import { useEffect } from "react"
import { Controller, useForm } from "react-hook-form"
import { zodResolver } from "@hookform/resolvers/zod"
import { Loader2 } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Field } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Switch } from "@/components/ui/switch"
import { SearchableCheckList } from "@/components/ui/check-list/SearchableCheckList"
import type { RoleDto } from "@/features/roles/types"
import { userUpdateSchema, type UserUpdateInput } from "../schemas"
import type { UserDto } from "../types"

interface UserDialogProps {
    user: UserDto | null
    roles: readonly RoleDto[]
    pending: boolean
    onOpenChange: (open: boolean) => void
    onSave: (input: UserUpdateInput) => void
}

/** Editar uma conta: nome, perfis (com busca) e ativa. O e-mail é a identidade do login e não muda aqui. */
export function UserDialog({ user, roles, pending, onOpenChange, onSave }: UserDialogProps) {
    const form = useForm<UserUpdateInput>({ resolver: zodResolver(userUpdateSchema), defaultValues: { nome: "", roleIds: [], ativo: true }, mode: "onChange" })
    useEffect(() => {
        if (user) form.reset({ nome: user.nome, roleIds: user.roleIds, ativo: user.ativo })
    }, [user, form])

    return (
        <Dialog open={user !== null} onOpenChange={onOpenChange}>
            <DialogContent className="sm:max-w-lg">
                <DialogHeader>
                    <DialogTitle>Editar conta</DialogTitle>
                    <DialogDescription>{user?.email}</DialogDescription>
                </DialogHeader>
                <form id="user-form" onSubmit={form.handleSubmit(onSave)} className="space-y-4" noValidate>
                    <Field id="user-nome" label="Nome" error={form.formState.errors.nome?.message}>
                        <Input id="user-nome" disabled={pending} {...form.register("nome")} />
                    </Field>
                    <Field id="user-perfis" label="Perfis" error={form.formState.errors.roleIds?.message}>
                        <Controller
                            control={form.control}
                            name="roleIds"
                            render={({ field }) => (
                                <SearchableCheckList
                                    ariaLabel="Perfis"
                                    items={roles.map((role) => ({ key: role.id, label: role.nome, description: role.acessoTotal ? "Acesso total" : role.descricao || null }))}
                                    value={field.value}
                                    onChange={field.onChange}
                                    searchPlaceholder="Buscar perfil..."
                                    emptyText="Nenhum perfil encontrado."
                                />
                            )}
                        />
                    </Field>
                    <Controller
                        control={form.control}
                        name="ativo"
                        render={({ field }) => (
                            <label className="flex items-center justify-between gap-4 rounded-md border border-border p-3 text-sm">
                                <span>
                                    <span className="font-medium">Conta ativa</span>
                                    <span className="block text-xs text-muted-foreground">Desativada, a conta não entra e as sessões abertas são encerradas.</span>
                                </span>
                                <Switch checked={field.value} disabled={pending} onCheckedChange={field.onChange} aria-label="Conta ativa" />
                            </label>
                        )}
                    />
                </form>
                <DialogFooter>
                    <Button type="button" variant="outline" className="bg-transparent" onClick={() => onOpenChange(false)} disabled={pending}>
                        Cancelar
                    </Button>
                    <Button type="submit" form="user-form" disabled={pending}>
                        {pending && <Loader2 className="h-4 w-4 animate-spin" />}
                        Salvar
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    )
}
