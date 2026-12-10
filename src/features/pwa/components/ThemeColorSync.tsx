"use client"

import { useEffect } from "react"
import { isThemeMode, type ThemeMode } from "@nandobfer/integracoes/tema"

/**
 * Cor da barra do sistema (`<meta name="theme-color">`) acompanhando o modo da pessoa sem recarregar (FOM-9): o layout
 * raiz já sai com a cor certa; aqui, a troca Claro/Escuro (`data-theme-mode` no `<html>`) atualiza a cor.
 */
export function ThemeColorSync({ colors }: { colors: Record<ThemeMode, string> }) {
    useEffect(() => {
        const root = document.documentElement
        const apply = () => {
            const mode = root.dataset.themeMode
            if (!isThemeMode(mode)) return
            document.querySelectorAll('meta[name="theme-color"]').forEach((meta) => meta.setAttribute("content", colors[mode]))
        }
        apply()
        const observer = new MutationObserver(apply)
        observer.observe(root, { attributes: true, attributeFilter: ["data-theme-mode"] })
        return () => observer.disconnect()
    }, [colors])
    return null
}
