"use client"

import { LANDING_LIMITS } from "../../constants"
import { LandingItemsShell } from "./LandingItemsShell"
import { LandingTextField } from "./LandingTextField"
import { RemoveItemButton } from "./RemoveItemButton"
import { landingPath, newLandingItemId, type LandingFormApi } from "./landing-form"
import { useLandingList } from "./useLandingList"

const NAME = "conteudo.inicio.destaques" as const

/** Destaques do início (as frases com ✓): de 0 a 5. */
export function LandingHighlightsField({ form, disabled }: { form: LandingFormApi; disabled?: boolean }) {
    const list = useLandingList(form, NAME)
    const { min, max } = LANDING_LIMITS.highlights
    return (
        <fieldset className="flex min-w-0 flex-col gap-2">
            <legend className="pb-2 text-sm font-medium">Destaques</legend>
            <LandingItemsShell
                items={list.fields}
                getId={(field) => field.key}
                label="Destaques do início"
                itemName={(_field, index) => `o destaque ${index + 1}`}
                min={min}
                max={max}
                addLabel="Adicionar destaque"
                emptyTitle="Nenhum destaque"
                disabled={disabled}
                error={list.error}
                onAdd={() => list.append({ id: newLandingItemId("destaque"), texto: "" })}
                onReorder={list.reorder}
                renderItem={(_field, index, drag) => (
                    <div className="flex items-start gap-3 rounded-md border border-border bg-card p-3">
                        <span className="pt-7">{drag.handle}</span>
                        <div className="min-w-0 flex-1">
                            <LandingTextField form={form} name={landingPath(NAME, index, "texto")} label={`Destaque ${index + 1}`} maxLength={LANDING_LIMITS.title} disabled={disabled} />
                        </div>
                        <span className="pt-6">
                            <RemoveItemButton label={`Remover o destaque ${index + 1}`} disabled={disabled} onClick={() => list.remove(index)} />
                        </span>
                    </div>
                )}
            />
        </fieldset>
    )
}
