"use client"

import { Controller, type FieldPath } from "react-hook-form"
import { Field } from "@/components/ui/field"
import { FieldTrigger } from "@/components/ui/field-trigger"
import { SearchPicker } from "@/components/ui/search-picker"
import { LANDING_FEATURE_ICON_LABELS, LANDING_FEATURE_ICONS, type LandingFeatureIcon } from "../../constants"
import { LANDING_ICONS } from "../landing-icons"
import type { LandingForm, LandingFormApi } from "./landing-form"

const OPTIONS = LANDING_FEATURE_ICONS.map((value) => ({ value, label: LANDING_FEATURE_ICON_LABELS[value] }))

function IconLabel({ value }: { value: LandingFeatureIcon }) {
    const Icon = LANDING_ICONS[value]
    return (
        <span className="flex items-center gap-2">
            <Icon aria-hidden className="h-4 w-4 text-primary" />
            {LANDING_FEATURE_ICON_LABELS[value]}
        </span>
    )
}

/** Ícone de um recurso: lista fixa e longa, então é um seletor com busca. */
export function LandingIconSelect({ form, name, label, disabled }: { form: LandingFormApi; name: FieldPath<LandingForm>; label: string; disabled?: boolean }) {
    const id = `landing-${name.replace(/\./g, "-")}`
    return (
        <Controller
            control={form.control}
            name={name}
            render={({ field, fieldState }) => (
                <Field id={id} label={label} error={fieldState.error?.message}>
                    <SearchPicker
                        trigger={<FieldTrigger id={id} placeholder="Escolha um ícone" value={field.value ? <IconLabel value={field.value as LandingFeatureIcon} /> : undefined} invalid={Boolean(fieldState.error)} disabled={disabled} />}
                        items={OPTIONS}
                        getKey={(option) => option.value}
                        renderItem={(option) => <IconLabel value={option.value} />}
                        onPick={(option) => field.onChange(option.value)}
                        searchKeys={["label"]}
                        selectedKeys={field.value ? [String(field.value)] : []}
                        disabled={disabled}
                        matchTriggerWidth
                        searchLabel="Buscar ícone"
                        listLabel="Ícones"
                        emptyText="Nenhum ícone."
                        emptySearchText="Nenhum ícone com esse nome."
                    />
                </Field>
            )}
        />
    )
}
