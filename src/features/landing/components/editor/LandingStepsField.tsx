"use client"

import { LANDING_LIMITS } from "../../constants"
import { LandingItemsShell } from "./LandingItemsShell"
import { LandingTextField } from "./LandingTextField"
import { RemoveItemButton } from "./RemoveItemButton"
import { landingPath, newLandingItemId, type LandingFormApi } from "./landing-form"
import { useLandingList } from "./useLandingList"

const NAME = "conteudo.passos.itens" as const

/** Passos de "Como funciona" (numerados na ordem): de 1 a 6. */
export function LandingStepsField({ form, disabled }: { form: LandingFormApi; disabled?: boolean }) {
    const list = useLandingList(form, NAME)
    const { min, max } = LANDING_LIMITS.steps
    return (
        <fieldset className="flex min-w-0 flex-col gap-2">
            <legend className="pb-2 text-sm font-medium">Passos</legend>
            <LandingItemsShell
                items={list.fields}
                getId={(field) => field.key}
                label="Passos"
                itemName={(_field, index) => `o passo ${index + 1}`}
                min={min}
                max={max}
                addLabel="Adicionar passo"
                emptyTitle="Nenhum passo"
                disabled={disabled}
                error={list.error}
                onAdd={() => list.append({ id: newLandingItemId("passo"), titulo: "", texto: "" })}
                onReorder={list.reorder}
                renderItem={(_field, index, drag) => (
                    <div className="flex items-start gap-3 rounded-md border border-border bg-card p-3">
                        <span className="pt-1">{drag.handle}</span>
                        <div className="flex min-w-0 flex-1 flex-col gap-3">
                            <LandingTextField form={form} name={landingPath(NAME, index, "titulo")} label={`Título do passo ${index + 1}`} maxLength={LANDING_LIMITS.title} disabled={disabled} />
                            <LandingTextField form={form} name={landingPath(NAME, index, "texto")} label={`Texto do passo ${index + 1}`} maxLength={LANDING_LIMITS.text} disabled={disabled} multiline />
                        </div>
                        <RemoveItemButton label={list.fields.length > min ? `Remover o passo ${index + 1}` : "Mantenha ao menos um passo"} disabled={disabled || list.fields.length <= min} onClick={() => list.remove(index)} />
                    </div>
                )}
            />
        </fieldset>
    )
}
