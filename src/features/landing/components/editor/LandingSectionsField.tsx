"use client"

import { useWatch } from "react-hook-form"
import { SortableList } from "@nandobfer/integracoes/react"
import { Switch } from "@/components/ui/switch"
import { ToggleCard } from "@/components/ui/toggle-card"
import { LANDING_SECTION_LABELS } from "../../constants"
import type { LandingFormApi } from "./landing-form"

/** Ordem e visibilidade das seções do meio da página (topo e início sempre no alto, rodapé sempre no fim) e a rede de partículas. */
export function LandingSectionsField({ form, disabled }: { form: LandingFormApi; disabled?: boolean }) {
    const secoes = useWatch({ control: form.control, name: "conteudo.secoes" })
    const network = useWatch({ control: form.control, name: "conteudo.particulas.redeNoInicio" })
    const set = (next: typeof secoes) => form.setValue("conteudo.secoes", next, { shouldDirty: true, shouldValidate: true })

    return (
        <div className="flex flex-col gap-6">
            <div className="flex flex-col gap-2">
                <p className="text-sm font-medium">Seções</p>
                <p className="text-xs text-muted-foreground">O topo e o início ficam sempre no alto e o rodapé, no fim. Seção escondida some da página e do menu.</p>
                <SortableList
                    items={secoes}
                    getId={(section) => section.id}
                    label="Seções da página"
                    disabled={disabled}
                    handleLabel={(section) => `Arrastar a seção ${LANDING_SECTION_LABELS[section.id]}`}
                    handleTooltip="Arraste para mudar a ordem na página"
                    onReorder={(ids) => set(ids.map((id) => secoes.find((section) => section.id === id)!))}
                    renderItem={(section, drag) => (
                        <div className="flex items-center gap-3 rounded-md border border-border bg-card p-3" data-testid={`landing-section-${section.id}`}>
                            {drag.handle}
                            <span className="min-w-0 flex-1 text-sm font-medium">{LANDING_SECTION_LABELS[section.id]}</span>
                            <Switch
                                aria-label={`Mostrar a seção ${LANDING_SECTION_LABELS[section.id]}`}
                                checked={section.visivel}
                                disabled={disabled}
                                onCheckedChange={(checked) => set(secoes.map((item) => (item.id === section.id ? { ...item, visivel: checked } : item)))}
                            />
                        </div>
                    )}
                />
            </div>
            <ToggleCard
                id="landing-rede-no-inicio"
                label="Rede de partículas"
                description="Linhas entre pontos que se ligam ao cursor, no início e no convite final."
                checked={network}
                disabled={disabled}
                onLabel="Ligada"
                offLabel="Desligada"
                onCheckedChange={(checked) => form.setValue("conteudo.particulas.redeNoInicio", checked, { shouldDirty: true })}
            />
        </div>
    )
}
