"use client"

import { useId, useState } from "react"
import { AnimatePresence, motion } from "framer-motion"
import { ArrowDown, ArrowUp, Pencil, Plus, Trash2 } from "lucide-react"
import { z } from "zod"
import { Collapse } from "@/components/motion/Collapse"
import { listItem } from "@/components/motion/presets"
import { InlineRenameField } from "@/components/list/InlineRenameField"
import { Button } from "@/components/ui/button"
import { ConfirmDialog } from "@/components/ui/confirm-dialog"
import { Input } from "@/components/ui/input"
import { normalizeName } from "@/features/despensa/normalize"
import { RECIPE_RESTRICTIONS_MAX, RESTRICTION_LABEL_MAX, type RestrictionOption } from "../constants"
import { restrictionKeyOf } from "../schemas"

const ICON_BUTTON_CLASS = "h-11 w-11 md:h-9 md:w-9"
const labelSchema = z.string().trim().min(1, "Informe o nome da restrição").max(RESTRICTION_LABEL_MAX, `Use até ${RESTRICTION_LABEL_MAX} caracteres`)

interface RestrictionListEditorProps {
    value: readonly RestrictionOption[]
    onChange: (next: RestrictionOption[]) => void
    disabled?: boolean
}

/** Nome repetido (sem acento nem caixa), ignorando a própria opção. */
export function duplicatedLabel(list: readonly RestrictionOption[], rotulo: string, ignoreKey?: string): boolean {
    const name = normalizeName(rotulo)
    return list.some((option) => option.chave !== ignoreKey && normalizeName(option.rotulo) === name)
}

/**
 * Lista de restrições e preferências do pedido de receita: incluir, renomear (a chave fica: as receitas antigas mantêm o
 * rótulo com que foram pedidas), remover com confirmação e reordenar com ↑/↓ (sem arrastar). Sem permissão de edição,
 * só leitura. Faz parte do formulário da aba (gravado no "Salvar").
 */
export function RestrictionListEditor({ value, onChange, disabled }: RestrictionListEditorProps) {
    const ids = useId()
    const [draft, setDraft] = useState("")
    const [error, setError] = useState<string | null>(null)
    const [renaming, setRenaming] = useState<string | null>(null)
    const [removing, setRemoving] = useState<RestrictionOption | null>(null)
    const full = value.length >= RECIPE_RESTRICTIONS_MAX

    const add = () => {
        const parsed = labelSchema.safeParse(draft)
        if (!parsed.success) return setError(parsed.error.issues[0]?.message ?? "Nome inválido")
        if (duplicatedLabel(value, parsed.data)) return setError(`"${parsed.data}" já está na lista.`)
        onChange([...value, { chave: restrictionKeyOf(parsed.data, value.map((option) => option.chave)), rotulo: parsed.data }])
        setDraft("")
        setError(null)
    }
    const move = (index: number, delta: -1 | 1) => {
        const next = [...value]
        const [row] = next.splice(index, 1)
        next.splice(index + delta, 0, row!)
        onChange(next)
    }

    return (
        <div className="flex flex-col gap-3">
            <ul className="flex flex-col divide-y rounded-md border" aria-label="Restrições e preferências">
                <AnimatePresence initial={false}>
                    {value.map((option, index) => (
                        <motion.li key={option.chave} layout="position" variants={listItem} initial="hidden" animate="visible" exit="exit" className="flex min-h-14 items-center gap-1 px-3 py-1.5">
                            {renaming === option.chave ? (
                                <div className="flex-1">
                                    <InlineRenameField
                                        defaultValue={option.rotulo}
                                        label={`Novo nome de ${option.rotulo}`}
                                        schema={labelSchema}
                                        pending={false}
                                        onCancel={() => setRenaming(null)}
                                        onSave={async (rotulo) => {
                                            if (duplicatedLabel(value, rotulo, option.chave)) {
                                                setError(`"${rotulo.trim()}" já está na lista.`)
                                                return false
                                            }
                                            setError(null)
                                            onChange(value.map((row) => (row.chave === option.chave ? { ...row, rotulo: rotulo.trim() } : row)))
                                            return true
                                        }}
                                    />
                                </div>
                            ) : (
                                <>
                                    <span className="min-w-0 flex-1 truncate text-sm">{option.rotulo}</span>
                                    {!disabled && (
                                        <>
                                            <Button type="button" variant="ghost" size="icon" className={ICON_BUTTON_CLASS} aria-label={`Subir ${option.rotulo}`} disabled={index === 0} onClick={() => move(index, -1)}>
                                                <ArrowUp className="h-4 w-4" aria-hidden />
                                            </Button>
                                            <Button type="button" variant="ghost" size="icon" className={ICON_BUTTON_CLASS} aria-label={`Descer ${option.rotulo}`} disabled={index === value.length - 1} onClick={() => move(index, 1)}>
                                                <ArrowDown className="h-4 w-4" aria-hidden />
                                            </Button>
                                            <Button type="button" variant="ghost" size="icon" className={ICON_BUTTON_CLASS} aria-label={`Renomear ${option.rotulo}`} onClick={() => setRenaming(option.chave)}>
                                                <Pencil className="h-4 w-4" aria-hidden />
                                            </Button>
                                            <Button type="button" variant="ghost" size="icon" className={ICON_BUTTON_CLASS} aria-label={`Remover ${option.rotulo}`} onClick={() => setRemoving(option)}>
                                                <Trash2 className="h-4 w-4 text-destructive" aria-hidden />
                                            </Button>
                                        </>
                                    )}
                                </>
                            )}
                        </motion.li>
                    ))}
                </AnimatePresence>
                {value.length === 0 && <li className="px-3 py-4 text-sm text-muted-foreground">Nenhuma restrição: o pedido de receita fica sem chips.</li>}
            </ul>
            {!disabled && (
                <div className="flex flex-col gap-1.5">
                    <label htmlFor={`${ids}-nova`} className="text-sm font-medium">
                        Nova restrição
                    </label>
                    <div className="flex gap-2">
                        <Input
                            id={`${ids}-nova`}
                            value={draft}
                            maxLength={RESTRICTION_LABEL_MAX}
                            placeholder="Ex.: Sem amendoim"
                            disabled={full}
                            className="h-11 md:h-9"
                            aria-invalid={Boolean(error) || undefined}
                            onChange={(event) => {
                                setDraft(event.target.value)
                                setError(null)
                            }}
                            onKeyDown={(event) => {
                                if (event.key !== "Enter") return
                                event.preventDefault()
                                add()
                            }}
                        />
                        <Button type="button" variant="outline" className="h-11 md:h-9" disabled={full || !draft.trim()} onClick={add}>
                            <Plus className="mr-1.5 h-4 w-4" aria-hidden />
                            Incluir
                        </Button>
                    </div>
                    {full && <p className="text-xs text-muted-foreground">Limite de {RECIPE_RESTRICTIONS_MAX} restrições.</p>}
                </div>
            )}
            <Collapse show={Boolean(error)}>
                <p role="alert" className="text-xs text-destructive">
                    {error}
                </p>
            </Collapse>
            <ConfirmDialog
                open={removing !== null}
                onOpenChange={(open) => !open && setRemoving(null)}
                title={`Remover ${removing?.rotulo ?? ""}?`}
                description="A opção sai do pedido de receita. As receitas antigas continuam com o nome com que foram pedidas."
                confirmLabel="Remover"
                variant="destructive"
                touch
                onConfirm={() => {
                    if (removing) onChange(value.filter((option) => option.chave !== removing.chave))
                    setRemoving(null)
                }}
            />
        </div>
    )
}
