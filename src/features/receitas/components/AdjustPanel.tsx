"use client"

import { useId } from "react"
import { Loader2, Wand2 } from "lucide-react"
import { z } from "zod"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { ResponsivePanel } from "@/components/ui/responsive-panel"
import { Textarea } from "@/components/ui/textarea"
import { usePersistentState } from "@/hooks/usePersistentState"
import { apiErrorMessage } from "@/lib/api"
import { cn } from "@/lib/utils"
import { RECIPE_ADJUST_MAX_LENGTH } from "../constants"
import { adjustDraftKey } from "../drafts"
import { useAdjustRecipe } from "../hooks/useRecipes"
import { ChoiceChips } from "./ChoiceChips"

const EXAMPLES = ["Mais rápido", "Sem cebola", "Para 4 pessoas", "Mais leve", "Sem forno"] as const
const draftSchema = z.string().max(RECIPE_ADJUST_MAX_LENGTH)

interface AdjustPanelProps {
    open: boolean
    onOpenChange: (open: boolean) => void
    /** Conta da sessão: o rascunho é isolado por ela. */
    userId: string
    recipeId: string
    versaoAtual: number
    returnFocus: () => HTMLElement | null
}

/**
 * "Pedir ajuste ao chef": texto livre (rascunho guardado por receita, para não perder ao fechar) e sugestões de um toque.
 * O ajuste roda em segundo plano; o resultado vira a versão atual com "o que mudou".
 */
export function AdjustPanel({ open, onOpenChange, userId, recipeId, versaoAtual, returnFocus }: AdjustPanelProps) {
    const ids = useId()
    const { value: texto, setValue: setTexto } = usePersistentState(adjustDraftKey(userId, recipeId), draftSchema, "")
    const adjust = useAdjustRecipe(recipeId)
    const ready = texto.trim().length > 0 && !adjust.isPending
    const submit = () => {
        if (!ready) return
        adjust.mutate(
            { texto: texto.trim(), versaoAtual },
            {
                onSuccess: () => {
                    setTexto("")
                    onOpenChange(false)
                    toast.success("Pedido enviado: o chef está ajustando a receita.")
                },
                onError: (error) => toast.error(apiErrorMessage(error, "Não foi possível pedir o ajuste.")),
            },
        )
    }

    return (
        <ResponsivePanel
            open={open}
            onOpenChange={onOpenChange}
            title="Pedir ajuste ao chef"
            description="Diga o que mudar. A receita ajustada vira a versão atual e as anteriores ficam guardadas."
            returnFocus={returnFocus}
            footer={
                <>
                    <Button type="button" variant="outline" className="h-11 md:h-9" onClick={() => onOpenChange(false)}>
                        Cancelar
                    </Button>
                    <Button type="button" className="h-11 md:h-9" disabled={!ready} onClick={submit}>
                        {adjust.isPending ? <Loader2 className="motion-safe:animate-spin" aria-hidden /> : <Wand2 aria-hidden />}
                        Enviar ao chef
                    </Button>
                </>
            }
        >
            <div className="flex flex-col gap-3">
                <label htmlFor={`${ids}-ajuste`} className="text-sm font-medium">
                    O que ajustar?
                </label>
                <Textarea
                    id={`${ids}-ajuste`}
                    rows={4}
                    maxLength={RECIPE_ADJUST_MAX_LENGTH}
                    enterKeyHint="send"
                    placeholder="Ex.: mais rápido, sem cebola, para 4 pessoas"
                    className="text-base md:text-sm"
                    value={texto}
                    onChange={(event) => setTexto(event.target.value)}
                    onKeyDown={(event) => {
                        if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return
                        event.preventDefault()
                        submit()
                    }}
                />
                <span className={cn("self-end text-xs tabular-nums text-muted-foreground", texto.length >= RECIPE_ADJUST_MAX_LENGTH && "text-destructive")}>
                    {texto.length}/{RECIPE_ADJUST_MAX_LENGTH}
                </span>
                <ChoiceChips label="Sugestões de ajuste" options={EXAMPLES.map((value) => ({ value, label: value }))} selected={[]} onToggle={(value) => setTexto((current) => (current.trim() ? `${current.trim()}, ${value.toLowerCase()}` : value).slice(0, RECIPE_ADJUST_MAX_LENGTH))} />
            </div>
        </ResponsivePanel>
    )
}
