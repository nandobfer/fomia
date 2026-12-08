"use client"

import { useThemeMode } from "@nandobfer/integracoes/tema/react"
import { Toaster } from "@/components/ui/toast"

/** Toasts no modo da pessoa (troca junto com o Claro/Escuro). */
export function AppToaster() {
    const { mode } = useThemeMode()
    return <Toaster richColors theme={mode} position="top-right" />
}
