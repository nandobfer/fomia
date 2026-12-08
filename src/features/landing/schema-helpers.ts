import { z } from "zod"
import { LANDING_FEATURE_ICONS, LANDING_LIMITS } from "./constants"

/** Peças comuns do schema da página de apresentação (mensagens em pt-BR). */

export const text = (label: string, max: number) =>
    z
        .string({ error: `Informe ${label}` })
        .trim()
        .min(1, `Informe ${label}`)
        .max(max, `Use no máximo ${max} caracteres`)

export const itemId = z.string({ error: "Item inválido" }).trim().min(1, "Item inválido").max(60, "Item inválido")

export const range = (label: string, { min, max }: { min: number; max: number }) => ({
    min: [min, min === 1 ? `Mantenha ao menos 1 ${label}` : `Mantenha ao menos ${min} ${label}`] as const,
    max: [max, `Use no máximo ${max} ${label}`] as const,
})

export const iconField = z.enum(LANDING_FEATURE_ICONS, { error: "Escolha um ícone" })

/** Destaques com ✓ do início (0 a 5). */
export const highlightsField = z
    .array(z.strictObject({ id: itemId, texto: text("o destaque", LANDING_LIMITS.title) }))
    .max(LANDING_LIMITS.highlights.max, `Use no máximo ${LANDING_LIMITS.highlights.max} destaques`)
