import { EXPIRY_SOON_DAYS, RECIPE_TIME_ZONE } from "./constants"

/** Vencimento (módulo PURO): datas `AAAA-MM-DD` comparadas no dia de São Paulo. */

const DAY_MS = 24 * 60 * 60 * 1000
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/

/** Hoje (`AAAA-MM-DD`) no fuso do app. */
export function todayIso(now: Date = new Date(), timeZone: string = RECIPE_TIME_ZONE): string {
    return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(now)
}

const dayNumber = (iso: string) => Math.round(Date.parse(`${iso}T00:00:00Z`) / DAY_MS)

/** Dias até a validade (0 = vence hoje, negativo = vencido); `null` sem validade válida. */
export function daysUntil(validade: string | null | undefined, today: string): number | null {
    if (!validade || !ISO_DATE.test(validade) || !ISO_DATE.test(today)) return null
    return dayNumber(validade) - dayNumber(today)
}

export const isExpired = (validade: string | null | undefined, today: string) => (daysUntil(validade, today) ?? 0) < 0

/** Vence em até 7 dias (e ainda não venceu). */
export function expiresSoon(validade: string | null | undefined, today: string): boolean {
    const days = daysUntil(validade, today)
    return days !== null && days >= 0 && days <= EXPIRY_SOON_DAYS
}

/** "vence hoje", "vence amanhã", "vence em N dias"; `null` fora da janela de 7 dias. */
export function expiryLabel(validade: string | null | undefined, today: string): string | null {
    if (!expiresSoon(validade, today)) return null
    const days = daysUntil(validade, today)!
    if (days === 0) return "vence hoje"
    if (days === 1) return "vence amanhã"
    return `vence em ${days} dias`
}
