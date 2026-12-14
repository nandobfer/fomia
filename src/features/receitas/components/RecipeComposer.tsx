"use client"

import { useId, useState } from "react"
import { ChevronDown, Loader2, SendHorizontal, SlidersHorizontal } from "lucide-react"
import { z } from "zod"
import { Collapse } from "@/components/motion/Collapse"
import { TextSwap } from "@/components/motion/PresenceSwap"
import { PRESS_FEEDBACK_CLASS } from "@/components/motion/presets"
import { Button } from "@/components/ui/button"
import { Label } from "@/components/ui/label"
import { Switch } from "@/components/ui/switch"
import { Textarea } from "@/components/ui/textarea"
import { usePersistentState } from "@/hooks/usePersistentState"
import { cn } from "@/lib/utils"
import { PANTRY_USAGE_DEFAULT, PANTRY_USAGE_LABELS, RECIPE_MESSAGES, RECIPE_TEXT_COUNTER_FROM, RECIPE_TEXT_MAX_LENGTH, type PantryUsageLevel, type RestrictionOption } from "../constants"
import { recipeRequestDraftKey } from "../drafts"
import { formatServings } from "../format"
import { useCreateRecipe } from "../hooks/useRecipes"
import type { RecipePreferencesDto } from "../types"
import { ChoiceChips } from "./ChoiceChips"
import { PantryUsageSlider } from "./PantryUsageSlider"
import { ServingsStepper } from "./ServingsStepper"

/** Amplia a área de toque do interruptor para 44 px de altura (o pseudo-elemento fica dentro do `<label>` dele). */
export const SWITCH_HIT_CLASS = "before:absolute before:inset-x-0 before:-inset-y-2.5 before:content-['']"
/** Id fixo do campo do pedido (o estado vazio do livro leva o foco a ele). */
export const RECIPE_TEXT_INPUT_ID = "receitas-pedido-texto"
const draftSchema = z.string().max(RECIPE_TEXT_MAX_LENGTH)

interface RecipeComposerProps {
    /** Conta da sessão: o rascunho é isolado por ela. */
    userId: string
    restricoes: readonly RestrictionOption[]
    preferencias: RecipePreferencesDto
    /** O chef pode gerar agora (ligado e com provedor válido). */
    available: boolean
    /** Já há uma geração ou ajuste em andamento. */
    busy: boolean
}

/**
 * Pedido de receita com cara de conversa: texto livre opcional (rascunho guardado no aparelho), enviável pelo botão ou
 * pelo Enter (Shift+Enter quebra a linha), e as preferências recolhíveis com o resumo: restrições (a última escolha já
 * vem marcada), porções (lembradas), o slider de uso da despensa (começa em "Apenas itens da despensa") e a opção de
 * priorizar o que vence logo (lembrada).
 */
export function RecipeComposer({ userId, restricoes, preferencias, available, busy }: RecipeComposerProps) {
    const ids = useId()
    const { value: texto, setValue: setTexto } = usePersistentState(recipeRequestDraftKey(userId), draftSchema, "")
    // A seleção guarda o rótulo que a pessoa viu ao marcar: quando o catálogo é relido e a opção foi renomeada (mesma
    // chave, outro rótulo) ou removida, ela sai da seleção — nada é enviado sem a pessoa ter escolhido.
    const [picked, setPicked] = useState<RestrictionOption[]>(() => restricoes.filter((option) => preferencias.restricoes.includes(option.chave)))
    const selected = restricoes.filter((option) => picked.some((row) => row.chave === option.chave && row.rotulo === option.rotulo)).map((option) => option.chave)
    const [porcoes, setPorcoes] = useState(preferencias.porcoes)
    const [slider, setSlider] = useState<PantryUsageLevel>(PANTRY_USAGE_DEFAULT)
    const [priorizar, setPriorizar] = useState(preferencias.priorizarVencimento)
    const [expanded, setExpanded] = useState(false)
    const create = useCreateRecipe()
    const blocked = !available || busy
    const disabled = blocked || create.isPending

    const summary = [formatServings(porcoes), ...restricoes.filter((option) => selected.includes(option.chave)).map((option) => option.rotulo), PANTRY_USAGE_LABELS[slider], ...(priorizar ? ["Vencimento primeiro"] : [])].join(" · ")
    const submit = () => {
        if (disabled) return
        create.mutate({ texto, restricoes: selected, porcoes, slider, priorizarVencimento: priorizar }, { onSuccess: () => setTexto("") })
    }
    const toggle = (chave: string) => {
        const option = restricoes.find((row) => row.chave === chave)
        if (!option) return
        setPicked((current) => (selected.includes(chave) ? current.filter((row) => row.chave !== chave) : [...current.filter((row) => row.chave !== chave), { chave, rotulo: option.rotulo }]))
    }

    return (
        <section aria-labelledby={`${ids}-titulo`} className="flex flex-col gap-3 rounded-2xl border bg-card p-3 shadow-sm md:p-4">
            <Label id={`${ids}-titulo`} htmlFor={RECIPE_TEXT_INPUT_ID} className="text-base font-semibold">
                O que você está com vontade de comer?
            </Label>
            <div className="flex items-end gap-2">
                <Textarea
                    id={RECIPE_TEXT_INPUT_ID}
                    rows={2}
                    maxLength={RECIPE_TEXT_MAX_LENGTH}
                    enterKeyHint="send"
                    placeholder="Ex.: algo leve com frango, pronto em 30 minutos"
                    className="min-h-11 flex-1 resize-none rounded-xl text-base md:text-sm"
                    value={texto}
                    aria-describedby={`${ids}-dica`}
                    onChange={(event) => setTexto(event.target.value)}
                    onKeyDown={(event) => {
                        if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return
                        event.preventDefault()
                        submit()
                    }}
                />
                <Button type="button" size="icon" className={cn("h-11 w-11 shrink-0 rounded-full", PRESS_FEEDBACK_CLASS)} aria-label="Pedir receita ao chef" disabled={disabled} onClick={submit}>
                    {create.isPending ? <Loader2 className="motion-safe:animate-spin" aria-hidden /> : <SendHorizontal aria-hidden />}
                </Button>
            </div>
            <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
                <span id={`${ids}-dica`}>Sem texto, o chef escolhe a partir da sua despensa.</span>
                {texto.length >= RECIPE_TEXT_COUNTER_FROM && (
                    <span className={cn("tabular-nums", texto.length >= RECIPE_TEXT_MAX_LENGTH && "text-destructive")} aria-live="polite">
                        {texto.length}/{RECIPE_TEXT_MAX_LENGTH}
                    </span>
                )}
            </div>
            <button
                type="button"
                className={cn("flex min-h-11 w-full items-center gap-2 rounded-lg border bg-background px-3 py-2 text-left text-sm hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring", PRESS_FEEDBACK_CLASS)}
                aria-expanded={expanded}
                aria-controls={`${ids}-preferencias`}
                onClick={() => setExpanded((current) => !current)}
            >
                <SlidersHorizontal className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
                <span className="min-w-0 flex-1 truncate">
                    <span className="font-medium">Preferências: </span>
                    <TextSwap value={summary} className="text-muted-foreground" />
                </span>
                <ChevronDown className={cn("h-4 w-4 shrink-0 text-muted-foreground motion-safe:transition-transform", expanded && "rotate-180")} aria-hidden />
            </button>
            <Collapse show={expanded}>
                <div id={`${ids}-preferencias`} className="flex flex-col gap-5 pt-1">
                    {restricoes.length > 0 && (
                        <div className="flex flex-col gap-2">
                            <span className="text-sm font-medium">Restrições e preferências</span>
                            <ChoiceChips label="Restrições e preferências" options={restricoes.map((option) => ({ value: option.chave, label: option.rotulo }))} selected={selected} onToggle={toggle} />
                        </div>
                    )}
                    <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-sm font-medium">Porções</span>
                        <ServingsStepper value={porcoes} onChange={setPorcoes} />
                    </div>
                    <PantryUsageSlider value={slider} onChange={setSlider} />
                    <div className="flex min-h-11 items-center justify-between gap-3">
                        <Label htmlFor={`${ids}-vencimento`} className="text-sm font-medium">
                            Priorizar itens perto do vencimento
                        </Label>
                        <Switch id={`${ids}-vencimento`} className={SWITCH_HIT_CLASS} checked={priorizar} onCheckedChange={setPriorizar} />
                    </div>
                </div>
            </Collapse>
            <Collapse show={busy && available}>
                <p className="text-sm text-muted-foreground" role="status">
                    {RECIPE_MESSAGES.busyHint}
                </p>
            </Collapse>
        </section>
    )
}
