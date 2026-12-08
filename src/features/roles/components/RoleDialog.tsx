"use client"

import { useEffect, useMemo } from "react"
import { Controller, useForm } from "react-hook-form"
import { zodResolver } from "@hookform/resolvers/zod"
import { Loader2 } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Field } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Switch } from "@/components/ui/switch"
import { Textarea } from "@/components/ui/textarea"
import { CheckTree } from "@/components/ui/check-tree/CheckTree"
import { PERMISSION_TREE } from "@/lib/permissions/catalog"
import type { CheckBranch } from "@/lib/check-tree"
import { roleInputSchema, type RoleInput } from "../schemas"
import type { RoleDto } from "../types"

/** Ramos do catálogo do Perfix como árvore de seleção (marcar o ramo marca todas as folhas). */
const TREE: readonly CheckBranch[] = PERMISSION_TREE.map((branch) => ({ id: branch.id, label: branch.label, children: branch.children.map((leaf) => ({ key: leaf.key, label: leaf.label, sensitive: "sensitive" in leaf ? leaf.sensitive : undefined })) }))
const VIEW_KEYS = new Map<string, string>(PERMISSION_TREE.map((branch) => [branch.id, branch.viewKey]))

/** Marcar qualquer folha de um ramo marca também a de visualizar dele (o Perfix exige). */
function withViewKeys(keys: Set<string>): string[] {
    const next = new Set(keys)
    for (const branch of PERMISSION_TREE) if (branch.children.some((leaf) => next.has(leaf.key))) next.add(VIEW_KEYS.get(branch.id)!)
    return [...next]
}

interface RoleDialogProps {
    open: boolean
    role: RoleDto | null
    pending: boolean
    onOpenChange: (open: boolean) => void
    onSave: (input: RoleInput) => void
}

/** Criar ou editar um perfil: nome, descrição, permissões (árvore com busca) e ativo. */
export function RoleDialog({ open, role, pending, onOpenChange, onSave }: RoleDialogProps) {
    const form = useForm<RoleInput>({ resolver: zodResolver(roleInputSchema), defaultValues: { nome: "", descricao: "", permissoes: [], ativo: true }, mode: "onChange" })
    useEffect(() => {
        if (open) form.reset(role ? { nome: role.nome, descricao: role.descricao, permissoes: role.permissoes, ativo: role.ativo } : { nome: "", descricao: "", permissoes: [], ativo: true })
    }, [open, role, form])
    const tree = useMemo(() => TREE, [])

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="sm:max-w-2xl">
                <DialogHeader>
                    <DialogTitle>{role ? "Editar perfil" : "Novo perfil"}</DialogTitle>
                    <DialogDescription>As permissões valem para todas as contas com este perfil, na próxima ação delas.</DialogDescription>
                </DialogHeader>
                <form id="role-form" onSubmit={form.handleSubmit(onSave)} className="max-h-[60vh] space-y-4 overflow-y-auto pr-1" noValidate>
                    <Field id="role-nome" label="Nome" error={form.formState.errors.nome?.message}>
                        <Input id="role-nome" disabled={pending} {...form.register("nome")} />
                    </Field>
                    <Field id="role-descricao" label="Descrição" error={form.formState.errors.descricao?.message}>
                        <Textarea id="role-descricao" rows={2} disabled={pending} {...form.register("descricao")} />
                    </Field>
                    <Field id="role-permissoes" label="Permissões" error={form.formState.errors.permissoes?.message}>
                        <Controller
                            control={form.control}
                            name="permissoes"
                            render={({ field }) => <CheckTree tree={tree} selected={new Set(field.value)} onChange={(next) => field.onChange(withViewKeys(next))} readOnly={pending} searchPlaceholder="Buscar permissão..." />}
                        />
                    </Field>
                    <Controller
                        control={form.control}
                        name="ativo"
                        render={({ field }) => (
                            <label className="flex items-center justify-between gap-4 rounded-md border border-border p-3 text-sm">
                                <span>
                                    <span className="font-medium">Perfil ativo</span>
                                    <span className="block text-xs text-muted-foreground">Desativado, as permissões dele deixam de valer para as contas.</span>
                                </span>
                                <Switch checked={field.value} disabled={pending} onCheckedChange={field.onChange} aria-label="Perfil ativo" />
                            </label>
                        )}
                    />
                </form>
                <DialogFooter>
                    <Button type="button" variant="outline" className="bg-transparent" onClick={() => onOpenChange(false)} disabled={pending}>
                        Cancelar
                    </Button>
                    <Button type="submit" form="role-form" disabled={pending}>
                        {pending && <Loader2 className="h-4 w-4 animate-spin" />}
                        Salvar
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    )
}
