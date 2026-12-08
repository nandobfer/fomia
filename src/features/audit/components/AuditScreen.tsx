"use client"

import { Fragment, useState } from "react"
import { AnimatePresence, motion } from "framer-motion"
import { ChevronDown, Loader2, ScrollText } from "lucide-react"
import { useInfiniteQuery } from "@tanstack/react-query"
import { format } from "date-fns"
import { ptBR } from "date-fns/locale"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { CadastroHeader } from "@/components/list/CadastroHeader"
import { CadastroTableCard } from "@/components/list/CadastroTableCard"
import { CadastroTableSkeleton } from "@/components/list/CadastroTableSkeleton"
import { EmptyState } from "@/components/feedback/EmptyState"
import { ErrorState } from "@/components/feedback/ErrorState"
import { api, unwrapApi } from "@/lib/api"
import type { ApiResponse } from "@/lib/types/api"
import { cn } from "@/lib/utils"
import type { AuditPageDto } from "../types"

const auditKey = ["audit"] as const

/** Administração › Auditoria: quem fez o quê e quando, da mais nova para a mais antiga (50 por página). */
export function AuditScreen() {
    const [open, setOpen] = useState<string | null>(null)
    const query = useInfiniteQuery({
        queryKey: auditKey,
        initialPageParam: null as string | null,
        queryFn: async ({ pageParam }) => unwrapApi((await api.get<ApiResponse<AuditPageDto>>("/audit", { params: pageParam ? { cursor: pageParam } : {} })).data),
        getNextPageParam: (page) => page.nextCursor,
    })
    const items = query.data?.pages.flatMap((page) => page.items) ?? []

    return (
        <div className="space-y-6">
            <CadastroHeader title="Auditoria" description="Registro das mudanças feitas no app, sem segredos." />
            <CadastroTableCard>
                {query.isPending ? (
                    <CadastroTableSkeleton columns={4} rows={8} />
                ) : query.isError ? (
                    <ErrorState title="Não foi possível carregar a auditoria" onRetry={() => void query.refetch()} />
                ) : items.length === 0 ? (
                    <EmptyState icon={ScrollText} title="Nada registrado ainda" />
                ) : (
                    <div className="space-y-4">
                        <Table>
                            <TableHeader>
                                <TableRow>
                                    <TableHead>Quando</TableHead>
                                    <TableHead>Quem</TableHead>
                                    <TableHead>Ação</TableHead>
                                    <TableHead>Registro</TableHead>
                                </TableRow>
                            </TableHeader>
                            <TableBody>
                                {items.map((item) => (
                                    <Fragment key={item.id}>
                                        <TableRow className="cursor-pointer" onClick={() => setOpen(open === item.id ? null : item.id)} aria-expanded={open === item.id}>
                                            <TableCell className="whitespace-nowrap text-sm">{format(new Date(item.timestamp), "dd/MM/yyyy HH:mm:ss", { locale: ptBR })}</TableCell>
                                            <TableCell className="text-sm">{item.userName ?? (item.userId === "system" ? "Sistema" : item.userId)}</TableCell>
                                            <TableCell>
                                                <Badge variant="secondary">{item.acao}</Badge>
                                            </TableCell>
                                            <TableCell className="text-sm">
                                                <span className="flex items-center gap-2">
                                                    {item.entidade}
                                                    <span className="truncate text-xs text-muted-foreground">{item.entidadeId}</span>
                                                    <ChevronDown className={cn("ml-auto h-4 w-4 shrink-0 transition-transform", open === item.id && "rotate-180")} aria-hidden />
                                                </span>
                                            </TableCell>
                                        </TableRow>
                                        <AnimatePresence initial={false}>
                                            {open === item.id && (
                                                <TableRow>
                                                    <TableCell colSpan={4} className="p-0">
                                                        <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} className="grid gap-3 overflow-hidden p-3 md:grid-cols-2">
                                                            <AuditValues label="Antes" value={item.antes} />
                                                            <AuditValues label="Depois" value={item.depois} />
                                                        </motion.div>
                                                    </TableCell>
                                                </TableRow>
                                            )}
                                        </AnimatePresence>
                                    </Fragment>
                                ))}
                            </TableBody>
                        </Table>
                        {query.hasNextPage && (
                            <div className="flex justify-center">
                                <Button variant="outline" className="bg-transparent" disabled={query.isFetchingNextPage} onClick={() => void query.fetchNextPage()}>
                                    {query.isFetchingNextPage && <Loader2 className="h-4 w-4 animate-spin" />}
                                    Carregar mais
                                </Button>
                            </div>
                        )}
                    </div>
                )}
            </CadastroTableCard>
        </div>
    )
}

function AuditValues({ label, value }: { label: string; value: Record<string, unknown> | null }) {
    return (
        <div className="space-y-1">
            <p className="text-xs font-semibold text-muted-foreground">{label}</p>
            <pre className="max-h-64 overflow-auto rounded-md bg-muted p-2 text-xs">{value ? JSON.stringify(value, null, 2) : "—"}</pre>
        </div>
    )
}
