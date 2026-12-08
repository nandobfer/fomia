import { format, isValid, parse } from "date-fns"

/** Apoio PURO da tela dos tokens: conversão da data de expiração (o `DatePicker` usa `yyyy-MM-dd`; a API recebe ISO, fim do dia no fuso do navegador). */

/** `yyyy-MM-dd` → ISO do fim desse dia (fuso do navegador); vazio = sem expiração. */
export function expiryFromDate(value: string): string | null {
    if (!value) return null
    const day = parse(value, "yyyy-MM-dd", new Date())
    if (!isValid(day)) return null
    day.setHours(23, 59, 59, 999)
    return day.toISOString()
}

/** ISO da expiração → `yyyy-MM-dd` do `DatePicker`. */
export function dateFromExpiry(value: string | null | undefined): string {
    if (!value) return ""
    const date = new Date(value)
    return isValid(date) ? format(date, "yyyy-MM-dd") : ""
}
