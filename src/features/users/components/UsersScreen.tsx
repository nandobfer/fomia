"use client"

import { useMemo, useState } from "react"
import { AnimatePresence, motion } from "framer-motion"
import { Users } from "lucide-react"
import { usePermissions } from "@nandobfer/perfix/react"
import { Badge } from "@/components/ui/badge"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { CadastroHeader } from "@/components/list/CadastroHeader"
import { CadastroTableCard } from "@/components/list/CadastroTableCard"
import { CadastroTableSkeleton } from "@/components/list/CadastroTableSkeleton"
import { StatusPill } from "@/components/list/StatusPill"
import { TableAction } from "@/components/list/TableAction"
import { EmptyState } from "@/components/feedback/EmptyState"
import { ErrorState } from "@/components/feedback/ErrorState"
import { listItem } from "@/components/motion/presets"
import { formatRelativePast } from "@/lib/relative-time"
import { useRoles } from "@/features/roles/hooks/useRoles"
import { useUpdateUser, useUsers, useUsersRealtime } from "../hooks/useUsers"
import type { UserDto } from "../types"
import { UserDialog } from "./UserDialog"

/** Administração › Usuários: contas, perfis de cada uma e ativa/desativada. */
export function UsersScreen() {
    const users = useUsers()
    const roles = useRoles()
    const update = useUpdateUser()
    const { can } = usePermissions()
    useUsersRealtime()
    const [editing, setEditing] = useState<UserDto | null>(null)
    const roleNames = useMemo(() => new Map((roles.data ?? []).map((role) => [role.id, role.nome])), [roles.data])
    const canEdit = can("users.edit")

    return (
        <div className="space-y-6">
            <CadastroHeader title="Usuários" description="Contas de acesso e os perfis de cada uma. Novas contas entram pelo cadastro (Integrações › Perfix abre ou fecha)." />
            <CadastroTableCard>
                {users.isPending ? (
                    <CadastroTableSkeleton columns={5} rows={6} />
                ) : users.isError ? (
                    <ErrorState title="Não foi possível carregar as contas" onRetry={() => void users.refetch()} />
                ) : users.data.length === 0 ? (
                    <EmptyState icon={Users} title="Nenhuma conta ainda" description="A primeira conta criada pelo cadastro vira a administradora." />
                ) : (
                    <Table>
                        <TableHeader>
                            <TableRow>
                                <TableHead>Nome</TableHead>
                                <TableHead>Perfis</TableHead>
                                <TableHead>Último acesso</TableHead>
                                <TableHead>Situação</TableHead>
                                <TableHead className="w-16 text-right">Ações</TableHead>
                            </TableRow>
                        </TableHeader>
                        <TableBody>
                            <AnimatePresence initial={false}>
                                {users.data.map((user) => (
                                    <motion.tr key={user.id} variants={listItem} initial="hidden" animate="visible" exit="exit" className="border-b transition-colors hover:bg-muted/50">
                                        <TableCell>
                                            <span className="block font-medium">{user.nome}</span>
                                            <span className="block text-xs text-muted-foreground">{user.email}</span>
                                        </TableCell>
                                        <TableCell>
                                            <div className="flex flex-wrap gap-1">
                                                {user.roleIds.length ? user.roleIds.map((id) => <Badge key={id} variant="secondary">{roleNames.get(id) ?? "Perfil removido"}</Badge>) : <span className="text-xs text-muted-foreground">Sem perfil</span>}
                                            </div>
                                        </TableCell>
                                        <TableCell className="text-sm text-muted-foreground">{user.ultimoAcesso ? formatRelativePast(user.ultimoAcesso) : "Nunca"}</TableCell>
                                        <TableCell>
                                            <StatusPill active={user.ativo} activeLabel="Ativa" inactiveLabel="Desativada" />
                                        </TableCell>
                                        <TableCell className="text-right">{canEdit && <TableAction type="edit" onClick={() => setEditing(user)} />}</TableCell>
                                    </motion.tr>
                                ))}
                            </AnimatePresence>
                        </TableBody>
                    </Table>
                )}
            </CadastroTableCard>
            <UserDialog
                user={editing}
                roles={roles.data ?? []}
                pending={update.isPending}
                onOpenChange={(open) => !open && setEditing(null)}
                onSave={(input) => editing && update.mutate({ id: editing.id, input }, { onSuccess: () => setEditing(null) })}
            />
        </div>
    )
}
