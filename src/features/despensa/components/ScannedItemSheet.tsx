"use client"

import { useId, useState } from "react"
import axios from "axios"
import { Plus } from "lucide-react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { Label } from "@/components/ui/label"
import { ResponsivePanel } from "@/components/ui/responsive-panel"
import { apiErrorMessage } from "@/lib/api"
import { PANTRY_MESSAGES, PANTRY_PACKAGE_LABELS } from "../constants"
import { useAddPantryPackages } from "../hooks/usePantry"
import type { PantryItemDto } from "../types"
import { formatPackagingUnit, formatQuantity, packageLabel } from "../units"
import { PantryItemThumbnail } from "./PantryItemThumbnail"
import { QuantityStepper } from "./QuantityStepper"

/** Aviso do produto adicionado: "Arroz: +2 pacotes na despensa". */
export const addedPackagesMessage = (item: Pick<PantryItemDto, "nome" | "embalagem">, embalagens: number) => `${item.nome}: +${formatQuantity(embalagens)} ${packageLabel(item.embalagem, embalagens)} na despensa`

interface ScannedItemSheetProps {
    item: PantryItemDto
    codigo: string
    open: boolean
    /** `gone`: o item sumiu (404) e o código passa a ser tratado como desconhecido. */
    onClose: (outcome: "added" | "closed" | "gone") => void
}

/**
 * Produto já cadastrado (escaneador): capa, nome, embalagem ("pacote de 5 kg") e marca, e SÓ a quantidade de embalagens
 * a adicionar, começando em 1 (o − para em 1, passo de 1 embalagem). "Adicionar" soma ao que já existe.
 */
export function ScannedItemSheet({ item, codigo, open, onClose }: ScannedItemSheetProps) {
    const id = useId()
    const add = useAddPantryPackages()
    const [value, setValue] = useState<number | null>(1)
    const error = value === null || !(value > 0) ? "Informe uma quantidade maior que zero" : null
    const plural = PANTRY_PACKAGE_LABELS[item.embalagem].plural
    const submit = () => {
        if (value === null || error) return
        add.mutate(
            { id: item.id, embalagens: value, codigo },
            {
                onSuccess: () => {
                    toast.success(addedPackagesMessage(item, value))
                    onClose("added")
                },
                onError: (failure) => {
                    if (axios.isAxiosError(failure) && failure.response?.status === 404) {
                        toast.error(PANTRY_MESSAGES.itemGone)
                        onClose("gone")
                        return
                    }
                    toast.error(apiErrorMessage(failure, "Não foi possível adicionar à despensa."))
                },
            },
        )
    }
    return (
        <ResponsivePanel
            open={open}
            onOpenChange={(next) => !next && !add.isPending && onClose("closed")}
            mobile="sheet"
            title={item.nome}
            footer={
                <Button type="button" className="h-11 w-full sm:w-auto md:h-9" disabled={error !== null || add.isPending} onClick={submit}>
                    <Plus className="mr-1 h-4 w-4" aria-hidden />
                    {add.isPending ? "Adicionando…" : "Adicionar"}
                </Button>
            }
        >
            <div className="flex min-w-0 flex-col gap-5" data-testid="scanned-item-sheet">
                <div className="flex min-w-0 items-center gap-4">
                    <PantryItemThumbnail item={item} size="lg" />
                    <dl className="flex min-w-0 flex-col gap-1 text-sm">
                        <dt className="sr-only">Embalagem</dt>
                        <dd className="font-medium">{formatPackagingUnit(item)}</dd>
                        {item.marca && (
                            <>
                                <dt className="sr-only">Marca</dt>
                                <dd className="text-muted-foreground">{item.marca}</dd>
                            </>
                        )}
                    </dl>
                </div>
                <div className="flex flex-col gap-1.5">
                    <Label htmlFor={`${id}-qtd`}>Quantidade ({plural})</Label>
                    <QuantityStepper id={`${id}-qtd`} value={value} label={plural} min={1} disabled={add.isPending} invalid={error !== null} onChange={setValue} />
                    {error && <p className="text-xs text-destructive">{error}</p>}
                </div>
            </div>
        </ResponsivePanel>
    )
}
