"use client"

import { useId, type ReactNode } from "react"
import { Ban, PackagePlus, Undo2 } from "lucide-react"
import { Collapse } from "@/components/motion/Collapse"
import { PresenceSwap } from "@/components/motion/PresenceSwap"
import { Button } from "@/components/ui/button"
import { Label } from "@/components/ui/label"
import { cn } from "@/lib/utils"
import { PANTRY_PACKAGE_LABELS } from "../../constants"
import { deparaLineAmount, type DeparaChoice } from "../../depara-choices"
import type { DeparaLineDto, PantryItemDto } from "../../types"
import { formatPackaging } from "../../units"
import { QuantityStepper } from "../QuantityStepper"
import { ProductSearchPicker } from "./ProductSearchPicker"

interface DeparaLineCardProps {
    linha: DeparaLineDto
    choice: DeparaChoice
    products: readonly PantryItemDto[]
    decided: boolean
    disabled?: boolean
    /** Aviso do item (ex.: "Já está na despensa: vinculado a Arroz"). */
    notice?: string | null
    /** Conteúdo do produto novo (fotos, leitura e conferência). */
    newProduct: ReactNode
    onChange: (choice: DeparaChoice) => void
}

/**
 * Um item da nota no depara: a linha como impressa ("2 UN · R$ 9,98"), o produto escolhido no seletor (com a quantidade
 * a somar, só leitura a granel), "Criar produto novo" e "Ignorar item" / "Desfazer". Sem produto, o cartão fica em
 * destaque.
 */
export function DeparaLineCard({ linha, choice, products, decided, disabled, notice, newProduct, onChange }: DeparaLineCardProps) {
    const id = useId()
    const amount = deparaLineAmount(linha)
    const selected = choice.tipo === "existente" ? (products.find((item) => item.id === choice.id) ?? null) : null
    const granel = linha.item.embalagem === "granel" || selected?.embalagem === "granel"
    const label = selected ? PANTRY_PACKAGE_LABELS[selected.embalagem].plural : "embalagens"
    return (
        <article className={cn("flex min-w-0 flex-col gap-3 rounded-lg border bg-card p-3 shadow-sm motion-safe:transition-colors motion-safe:duration-200", !decided && "border-destructive bg-destructive/5", choice.tipo === "ignorar" && "opacity-70")} aria-label={linha.descricao} data-decided={decided || undefined}>
            <header className="flex min-w-0 flex-col gap-0.5">
                <h3 className="break-words font-medium">{linha.descricao}</h3>
                {amount && <p className="text-sm text-muted-foreground tabular-nums">{amount}</p>}
            </header>
            <PresenceSwap swapKey={choice.tipo === "ignorar" ? "ignorar" : choice.tipo === "novo" ? "novo" : "produto"}>
                {choice.tipo === "ignorar" ? (
                    <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
                        <p className="text-sm text-muted-foreground">Item ignorado: nada será gravado.</p>
                        <Button type="button" variant="outline" className="h-11 md:h-8" disabled={disabled} onClick={() => onChange(choice.antes ?? { tipo: "vazio" })}>
                            <Undo2 className="mr-1 h-4 w-4" aria-hidden />
                            Desfazer
                        </Button>
                    </div>
                ) : choice.tipo === "novo" ? (
                    <div className="flex min-w-0 flex-col gap-2">{newProduct}</div>
                ) : (
                    <div className="flex min-w-0 flex-col gap-3">
                        <div className="flex min-w-0 flex-col gap-1.5">
                            <Label htmlFor={`${id}-produto`}>Produto na despensa</Label>
                            <ProductSearchPicker id={`${id}-produto`} products={products} value={selected} disabled={disabled} invalid={!selected} label={`Produto de ${linha.descricao}`} onPick={(item) => onChange({ tipo: "existente", id: item.id, quantidade: choice.tipo === "existente" ? choice.quantidade : linha.item.quantidade })} />
                        </div>
                        <Collapse show={selected !== null}>
                            <div className="flex min-w-0 flex-col gap-1.5">
                                <Label htmlFor={`${id}-qtd`}>Quantidade a somar ({label})</Label>
                                {granel ? (
                                    <p id={`${id}-qtd`} className="text-sm tabular-nums">
                                        {formatPackaging(linha.item)} (a granel, como na nota)
                                    </p>
                                ) : (
                                    <QuantityStepper id={`${id}-qtd`} value={choice.tipo === "existente" ? choice.quantidade : null} label={label} disabled={disabled} invalid={choice.tipo === "existente" && !(choice.quantidade !== null && choice.quantidade > 0)} onChange={(quantidade) => choice.tipo === "existente" && onChange({ ...choice, quantidade })} />
                                )}
                            </div>
                        </Collapse>
                    </div>
                )}
            </PresenceSwap>
            <Collapse show={Boolean(notice)}>
                <p className="text-xs font-medium text-foreground" role="status">
                    {notice}
                </p>
            </Collapse>
            {choice.tipo !== "ignorar" && (
                <div className="flex flex-wrap gap-2">
                    {choice.tipo === "novo" ? (
                        <Button type="button" variant="ghost" className="h-11 md:h-8" disabled={disabled} onClick={() => onChange({ tipo: "vazio" })}>
                            <Undo2 className="mr-1 h-4 w-4" aria-hidden />
                            Escolher da despensa
                        </Button>
                    ) : (
                        <Button type="button" variant="outline" className="h-11 md:h-8" disabled={disabled} onClick={() => onChange({ tipo: "novo", aguardando: false, draft: null })}>
                            <PackagePlus className="mr-1 h-4 w-4" aria-hidden />
                            Criar produto novo
                        </Button>
                    )}
                    <Button type="button" variant="ghost" className="h-11 text-muted-foreground md:h-8" disabled={disabled} onClick={() => onChange({ tipo: "ignorar", antes: choice })}>
                        <Ban className="mr-1 h-4 w-4" aria-hidden />
                        Ignorar item
                    </Button>
                </div>
            )}
        </article>
    )
}
