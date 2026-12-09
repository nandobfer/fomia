"use client"

import { useState } from "react"
import { AnimatePresence, motion } from "framer-motion"
import { Package, Pencil, Refrigerator, Tags, Trash2 } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { ConfirmDialog } from "@/components/ui/confirm-dialog"
import { Skeleton } from "@/components/ui/skeleton"
import { CadastroMultiSelect } from "@/components/list/CadastroMultiSelect"
import { SearchInput } from "@/components/list/SearchInput"
import { EmptyState } from "@/components/feedback/EmptyState"
import { ErrorState } from "@/components/feedback/ErrorState"
import { listItem } from "@/components/motion/presets"
import { useDebouncedSearch } from "@/hooks/useDebouncedSearch"
import { withBasePath } from "@/lib/base-path"
import { PANTRY_MESSAGES, removeItemQuestion } from "../constants"
import { useAdjustPantryQuantity, usePantryCategories, usePantryItems, useRemovePantryItem } from "../hooks/usePantry"
import type { PantryItemDto } from "../types"
import { formatAmount } from "../units"
import { AdjustQuantityDialog } from "./AdjustQuantityDialog"

function Thumbnail({ item }: { item: PantryItemDto }) {
    const [broken, setBroken] = useState(false)
    const first = item.fotos[0]
    if (!first || broken)
        return (
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-md border bg-muted text-muted-foreground">
                <Package className="h-5 w-5" aria-hidden />
            </div>
        )
    // eslint-disable-next-line @next/next/no-img-element -- foto privada, servida pela API com a sessão da dona
    return <img src={withBasePath(`/api/despensa/itens/${item.id}/fotos/${first}`)} alt="" className="h-12 w-12 shrink-0 rounded-md border object-cover" loading="lazy" onError={() => setBroken(true)} />
}

/** Lista da Minha despensa: ordem alfabética, busca por nome, filtro por categorias, ajustar quantidade e remover. */
export function PantryList() {
    const [busca, setBusca] = useState("")
    const [categorias, setCategorias] = useState<string[]>([])
    const [searchText, setSearchText] = useDebouncedSearch(busca, setBusca, 300)
    const items = usePantryItems({ busca, categorias })
    const categories = usePantryCategories()
    const adjust = useAdjustPantryQuantity()
    const remove = useRemovePantryItem()
    const [adjusting, setAdjusting] = useState<PantryItemDto | null>(null)
    const [removing, setRemoving] = useState<PantryItemDto | null>(null)
    const filtered = busca.trim().length > 0 || categorias.length > 0

    return (
        <Card>
            <CardHeader className="gap-3">
                <CardTitle className="text-base">Itens</CardTitle>
                <div className="flex flex-col gap-2 sm:flex-row">
                    <SearchInput value={searchText} onChange={setSearchText} placeholder="Buscar por nome" label="Buscar na despensa" className="sm:max-w-xs" />
                    {(categories.data?.length ?? 0) > 0 && (
                        <CadastroMultiSelect options={(categories.data ?? []).map((value) => ({ value, label: value }))} selected={categorias} onSelect={setCategorias} placeholder="Categorias" icon={Tags} aria-label="Filtrar por categorias" searchable className="sm:w-56" />
                    )}
                </div>
            </CardHeader>
            <CardContent>
                {items.isPending ? (
                    <div className="flex flex-col gap-3" aria-label="Carregando a despensa">
                        {Array.from({ length: 4 }, (_, index) => (
                            <Skeleton key={index} className="h-16 w-full" />
                        ))}
                    </div>
                ) : items.isError ? (
                    <ErrorState title="Não foi possível carregar a sua despensa" onRetry={() => void items.refetch()} />
                ) : items.data.length === 0 ? (
                    filtered ? (
                        <EmptyState icon={Package} title="Nenhum item encontrado" description="Mude a busca ou as categorias escolhidas." />
                    ) : (
                        <EmptyState icon={Refrigerator} title="Sua despensa está vazia" description="Faça o primeiro envio acima: descreva os itens ou fotografe as embalagens e a nota fiscal." />
                    )
                ) : (
                    <ul className="flex flex-col divide-y">
                        <AnimatePresence initial={false}>
                            {items.data.map((item) => (
                                <motion.li key={item.id} variants={listItem} initial="hidden" animate="visible" exit="exit" className="flex items-center gap-3 py-3">
                                    <Thumbnail item={item} />
                                    <div className="min-w-0 flex-1">
                                        <div className="flex flex-wrap items-center gap-2">
                                            <span className="truncate font-medium">{item.nome}</span>
                                            {item.quantidade === 0 && <Badge variant="destructive">{PANTRY_MESSAGES.outOfStock}</Badge>}
                                        </div>
                                        <p className="text-sm text-muted-foreground">
                                            {formatAmount(item.quantidade, item.unidade)}
                                            {item.marca ? ` · ${item.marca}` : ""}
                                        </p>
                                        {item.categorias.length > 0 && (
                                            <div className="mt-1 flex flex-wrap gap-1">
                                                {item.categorias.map((categoria) => (
                                                    <Badge key={categoria} variant="secondary">
                                                        {categoria}
                                                    </Badge>
                                                ))}
                                            </div>
                                        )}
                                    </div>
                                    <div className="flex shrink-0 gap-1">
                                        <Button type="button" size="icon" variant="ghost" aria-label={`Ajustar quantidade de ${item.nome}`} onClick={() => setAdjusting(item)}>
                                            <Pencil className="h-4 w-4" aria-hidden />
                                        </Button>
                                        <Button type="button" size="icon" variant="ghost" aria-label={`Remover ${item.nome}`} onClick={() => setRemoving(item)}>
                                            <Trash2 className="h-4 w-4" aria-hidden />
                                        </Button>
                                    </div>
                                </motion.li>
                            ))}
                        </AnimatePresence>
                    </ul>
                )}
            </CardContent>
            <AdjustQuantityDialog
                item={adjusting}
                pending={adjust.isPending}
                onOpenChange={(open) => !open && setAdjusting(null)}
                onSave={(quantidade) => adjusting && adjust.mutate({ id: adjusting.id, quantidade }, { onSuccess: () => setAdjusting(null) })}
            />
            <ConfirmDialog
                open={removing !== null}
                onOpenChange={(open) => !open && setRemoving(null)}
                title={removing ? removeItemQuestion(removing.nome) : ""}
                description="As fotos do item também serão apagadas."
                confirmLabel="Remover"
                cancelLabel="Cancelar"
                variant="destructive"
                pending={remove.isPending}
                onConfirm={() => removing && remove.mutate(removing.id, { onSuccess: () => setRemoving(null) })}
            />
        </Card>
    )
}
