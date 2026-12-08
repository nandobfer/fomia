"use client"

import { useState } from "react"
import { AnimatePresence, motion } from "framer-motion"
import { Plus, ShieldCheck } from "lucide-react"
import { usePermissions } from "@nandobfer/perfix/react"
import { Badge } from "@/components/ui/badge"
import { ConfirmDialog } from "@/components/ui/confirm-dialog"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { CadastroHeader } from "@/components/list/CadastroHeader"
import { CadastroTableCard } from "@/components/list/CadastroTableCard"
import { CadastroTableSkeleton } from "@/components/list/CadastroTableSkeleton"
import { StatusPill } from "@/components/list/StatusPill"
import { TableAction } from "@/components/list/TableAction"
import { EmptyState } from "@/components/feedback/EmptyState"
import { ErrorState } from "@/components/feedback/ErrorState"
import { listItem } from "@/components/motion/presets"
import { ALL_PERMISSION_KEYS } from "@/lib/permissions/catalog"
import { useDeleteRole, useRoles, useRolesRealtime, useSaveRole } from "../hooks/useRoles"
import type { RoleDto } from "../types"
import { RoleDialog } from "./RoleDialog"

/** Administração › Perfis de acesso: cargos do Perfix e as permissões de cada um. */
export function RolesScreen() {
    const roles = useRoles()
    const save = useSaveRole()
    const remove = useDeleteRole()
    const { can } = usePermissions()
    useRolesRealtime()
    const [dialog, setDialog] = useState<{ role: RoleDto | null } | null>(null)
    const [deleting, setDeleting] = useState<RoleDto | null>(null)
    const canEdit = can("roles.edit")

    return (
        <div className="space-y-6">
            <CadastroHeader title="Perfis de acesso" description="Cada perfil reúne permissões; uma conta pode ter vários perfis." actionLabel={canEdit ? "Novo perfil" : undefined} actionIcon={<Plus className="h-4 w-4" />} onAction={canEdit ? () => setDialog({ role: null }) : undefined} />
            <CadastroTableCard>
                {roles.isPending ? (
                    <CadastroTableSkeleton columns={5} rows={4} />
                ) : roles.isError ? (
                    <ErrorState title="Não foi possível carregar os perfis" onRetry={() => void roles.refetch()} />
                ) : roles.data.length === 0 ? (
                    <EmptyState icon={ShieldCheck} title="Nenhum perfil" description="Os perfis iniciais nascem na primeira subida do app." />
                ) : (
                    <Table>
                        <TableHeader>
                            <TableRow>
                                <TableHead>Perfil</TableHead>
                                <TableHead>Permissões</TableHead>
                                <TableHead>Contas</TableHead>
                                <TableHead>Situação</TableHead>
                                <TableHead className="w-24 text-right">Ações</TableHead>
                            </TableRow>
                        </TableHeader>
                        <TableBody>
                            <AnimatePresence initial={false}>
                                {roles.data.map((role) => (
                                    <motion.tr key={role.id} variants={listItem} initial="hidden" animate="visible" exit="exit" className="border-b transition-colors hover:bg-muted/50">
                                        <TableCell>
                                            <span className="block font-medium">{role.nome}</span>
                                            {role.descricao && <span className="block text-xs text-muted-foreground">{role.descricao}</span>}
                                        </TableCell>
                                        <TableCell>{role.acessoTotal ? <Badge>Acesso total</Badge> : <span className="text-sm text-muted-foreground">{role.permissoes.length} de {ALL_PERMISSION_KEYS.length}</span>}</TableCell>
                                        <TableCell className="text-sm">{role.usuarios}</TableCell>
                                        <TableCell>
                                            <StatusPill active={role.ativo} />
                                        </TableCell>
                                        <TableCell className="text-right">
                                            {canEdit && !role.acessoTotal && (
                                                <div className="flex justify-end gap-1">
                                                    <TableAction type="edit" onClick={() => setDialog({ role })} />
                                                    {!role.sistema && <TableAction type="delete" onClick={() => setDeleting(role)} disabled={role.usuarios > 0} disabledReason="Há contas com este perfil" />}
                                                </div>
                                            )}
                                        </TableCell>
                                    </motion.tr>
                                ))}
                            </AnimatePresence>
                        </TableBody>
                    </Table>
                )}
            </CadastroTableCard>
            <RoleDialog
                open={dialog !== null}
                role={dialog?.role ?? null}
                pending={save.isPending}
                onOpenChange={(open) => !open && setDialog(null)}
                onSave={(input) => save.mutate({ id: dialog?.role?.id ?? null, input }, { onSuccess: () => setDialog(null) })}
            />
            <ConfirmDialog
                open={deleting !== null}
                onOpenChange={(open) => !open && setDeleting(null)}
                title="Excluir perfil?"
                description={`O perfil "${deleting?.nome ?? ""}" será excluído. Essa ação não pode ser desfeita.`}
                confirmLabel="Excluir"
                variant="destructive"
                pending={remove.isPending}
                onConfirm={() => deleting && remove.mutate(deleting.id, { onSuccess: () => setDeleting(null) })}
            />
        </div>
    )
}
