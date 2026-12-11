"use client"

import { useEffect, useRef } from "react"

/** Marca da entrada que o modal empilha no histórico (junto do `history.state` do Next, que é preservado). */
export const CLOSE_ON_BACK_KEY = "__fomiaCloseOnBack"

/** Marca da entrada de baixo (a que o modal protege): só voltar até ela pode rearmar a proteção. */
export const CLOSE_ON_BACK_BASE_KEY = "__fomiaCloseOnBackBase"

let nextToken = 0

const currentState = (): Record<string, unknown> => {
    const state: unknown = window.history.state
    return state && typeof state === "object" ? (state as Record<string, unknown>) : {}
}
const topToken = (): unknown => currentState()[CLOSE_ON_BACK_KEY]
/** O `history.state` da entrada atual sem as marcas deste hook. */
const cleanState = () => {
    const rest = { ...currentState() }
    delete rest[CLOSE_ON_BACK_KEY]
    delete rest[CLOSE_ON_BACK_BASE_KEY]
    return rest
}

/**
 * Fecha um modal pelo voltar do aparelho (gesto ou botão). Ao abrir, empilha uma entrada com o mesmo endereço e o
 * `history.state` atual (o do Next continua), marcada com um token; o `popstate` que a tira fecha o modal. Fechado por
 * outro caminho (X, toque fora, Esc ou a tela trocou), a entrada é consumida com `history.back()` — só se ela ainda for
 * a do topo, para nunca desfazer uma navegação que já empilhou outra entrada por cima.
 *
 * Uma entrada só por modal: camadas internas (ex.: uma confirmação) não empilham a própria. Quando o voltar deve
 * fechar só a camada interna (ou nada, durante uma ação pendente), `onClose` devolve `false`: o modal continua aberto
 * e a entrada é empilhada de novo, mantendo a proteção do próximo voltar. Só rearma quando o voltar chegou à entrada
 * de baixo que o modal protege (marcada ao abrir): um salto pelo histórico para outra entrada (outra rota ou uma
 * entrada mais antiga) segue sem escrever nada, para não cortar as entradas à frente (o Avançar continua valendo).
 */
export function useCloseOnBack(open: boolean, onClose: () => boolean | void) {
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
        const push = () => {
            const state = cleanState()
            window.history.replaceState({ ...state, [CLOSE_ON_BACK_BASE_KEY]: token }, "", window.location.href)
            window.history.pushState({ ...state, [CLOSE_ON_BACK_KEY]: token }, "", window.location.href)
            pending = true
        }
        const timer = window.setTimeout(push, 0)
        const onPopState = () => {
            if (!pending || topToken() === token) return
            pending = false
            const atBase = currentState()[CLOSE_ON_BACK_BASE_KEY] === token
            if (onCloseRef.current() === false && atBase) push()
        }
        window.addEventListener("popstate", onPopState)
        return () => {
            window.clearTimeout(timer)
            window.removeEventListener("popstate", onPopState)
            if (pending && topToken() === token) window.history.back()
        }
    }, [open])
}
