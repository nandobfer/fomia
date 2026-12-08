"use client"

import type { FieldPath } from "react-hook-form"
import { Field } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import type { LandingForm, LandingFormApi } from "./landing-form"

interface LandingTextFieldProps {
    form: LandingFormApi
    name: FieldPath<LandingForm>
    label: string
    maxLength: number
    disabled?: boolean
    multiline?: boolean
    helperText?: string
}

/** Campo de texto do rascunho, com o erro do schema, a ajuda e o limite de caracteres. */
export function LandingTextField({ form, name, label, maxLength, disabled, multiline, helperText }: LandingTextFieldProps) {
    const error = form.getFieldState(name, form.formState).error?.message
    const id = `landing-${name.replace(/\./g, "-")}`
    const props = { id, maxLength, disabled, "aria-invalid": error ? true : undefined, ...form.register(name) }
    return (
        <Field id={id} label={label} error={error}>
            {multiline ? <Textarea rows={3} {...props} /> : <Input {...props} />}
            {helperText && !error && <p className="text-xs text-muted-foreground">{helperText}</p>}
        </Field>
    )
}
