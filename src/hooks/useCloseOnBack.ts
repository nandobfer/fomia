"use client"

import { useEffect, useRef } from "react"

/** Marca da entrada que o modal empilha no histórico (junto do `history.state` do Next, que é preservado). */
export const CLOSE_ON_BACK_KEY = "__fomiaCloseOnBack"

let nextToken = 0

const topToken = (): unknown => {
    const state: unknown = window.history.state
    return state && typeof state === "object" ? (state as Record<string, unknown>)[CLOSE_ON_BACK_KEY] : undefined
}

/**
 * Fecha um modal pelo voltar do aparelho (gesto ou botão). Ao abrir, empilha uma entrada com o mesmo endereço e o
 * `history.state` atual (o do Next continua), marcada com um token; o `popstate` que a tira fecha o modal. Fechado por
 * outro caminho (X, toque fora, Esc ou a tela trocou), a entrada é consumida com `history.back()` — só se ela ainda for
 * a do topo, para nunca desfazer uma navegação que já empilhou outra entrada por cima.
 */
export function useCloseOnBack(open: boolean, onClose: () => void) {
    const onCloseRef = useRef(onClose)
    useEffect(() => {
        onCloseRef.current = onClose
    })

    useEffect(() => {
        if (!open) return
        nextToken += 1
        const token = `back-${nextToken}`
        let pending = false
        // Empilha na próxima volta do loop: a montagem dupla do Strict Mode (montar, limpar, montar) cancela a primeira
        // antes de ela empilhar, em vez de empilhar e voltar (o `back()` é assíncrono e tiraria a entrada da segunda).
        const timer = window.setTimeout(() => {
            const current: unknown = window.history.state
            const base = current && typeof current === "object" ? (current as Record<string, unknown>) : {}
            window.history.pushState({ ...base, [CLOSE_ON_BACK_KEY]: token }, "", window.location.href)
            pending = true
        }, 0)
        const onPopState = () => {
            if (!pending || topToken() === token) return
            pending = false
            onCloseRef.current()
        }
        window.addEventListener("popstate", onPopState)
        return () => {
            window.clearTimeout(timer)
            window.removeEventListener("popstate", onPopState)
            if (pending && topToken() === token) window.history.back()
        }
    }, [open])
}
