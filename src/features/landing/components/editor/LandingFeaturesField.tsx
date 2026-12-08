"use client"

import { LANDING_LIMITS } from "../../constants"
import { LandingIconSelect } from "./LandingIconSelect"
import { LandingItemsShell } from "./LandingItemsShell"
import { LandingTextField } from "./LandingTextField"
import { RemoveItemButton } from "./RemoveItemButton"
import { landingPath, newLandingItemId, type LandingFormApi } from "./landing-form"
import { useLandingList } from "./useLandingList"

const NAME = "conteudo.recursos.itens" as const

/** Cartões de Recursos: ícone (lista fixa), título e texto; de 1 a 9. */
export function LandingFeaturesField({ form, disabled }: { form: LandingFormApi; disabled?: boolean }) {
    const list = useLandingList(form, NAME)
    const { min, max } = LANDING_LIMITS.features
    return (
        <fieldset className="flex min-w-0 flex-col gap-2">
            <legend className="pb-2 text-sm font-medium">Cartões</legend>
            <LandingItemsShell
                items={list.fields}
                getId={(field) => field.key}
                label="Cartões de recursos"
                itemName={(_field, index) => `o recurso ${index + 1}`}
                min={min}
                max={max}
                addLabel="Adicionar recurso"
                emptyTitle="Nenhum recurso"
                disabled={disabled}
                error={list.error}
                onAdd={() => list.append({ id: newLandingItemId("recurso"), icone: "message", titulo: "", texto: "" })}
                onReorder={list.reorder}
                renderItem={(_field, index, drag) => (
                    <div className="flex items-start gap-3 rounded-md border border-border bg-card p-3">
                        <span className="pt-1">{drag.handle}</span>
                        <div className="flex min-w-0 flex-1 flex-col gap-3">
                            <LandingIconSelect form={form} name={landingPath(NAME, index, "icone")} label={`Ícone do recurso ${index + 1}`} disabled={disabled} />
                            <LandingTextField form={form} name={landingPath(NAME, index, "titulo")} label={`Título do recurso ${index + 1}`} maxLength={LANDING_LIMITS.title} disabled={disabled} />
                            <LandingTextField form={form} name={landingPath(NAME, index, "texto")} label={`Texto do recurso ${index + 1}`} maxLength={LANDING_LIMITS.text} disabled={disabled} multiline />
                        </div>
                        <RemoveItemButton label={list.fields.length > min ? `Remover o recurso ${index + 1}` : "Mantenha ao menos um recurso"} disabled={disabled || list.fields.length <= min} onClick={() => list.remove(index)} />
                    </div>
                )}
            />
        </fieldset>
    )
}
