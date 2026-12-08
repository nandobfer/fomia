"use client"

import { useThemeRealtime } from "@/features/theme/hooks/useThemeRealtime"

/** Assinaturas de tempo real que valem em toda a área logada (tema salvo em outra tela). */
export function AppRealtime() {
    useThemeRealtime()
    return null
}
