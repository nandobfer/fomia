/**
 * @vitest-environment happy-dom
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { act, cleanup, renderHook, waitFor } from "@testing-library/react"
import { CLOSE_ON_BACK_BASE_KEY, CLOSE_ON_BACK_KEY, useCloseOnBack } from "@/hooks/useCloseOnBack"
import * as history from "../helpers/history"

/** Gravação dos `replaceState` do teste atual (a marca da entrada de baixo vem do hook, não do teste). */
let replaced: ReturnType<typeof history.recordReplaceState>
/** O navegador volta UMA entrada: para a de baixo, como o hook a gravou. */
const backToBase = () => history.backToBase(replaced)

const marked = () => {
    const state: unknown = window.history.state
    return Boolean(state && typeof state === "object" && CLOSE_ON_BACK_KEY in state)
}

describe("useCloseOnBack", () => {
    beforeEach(() => {
        replaced = history.recordReplaceState()
    })
    afterEach(() => {
        cleanup()
        vi.restoreAllMocks()
        window.history.replaceState(null, "", window.location.href)
    })

    it("aberto, empilha uma entrada marcada no mesmo endereço, preservando o state atual (o do Next)", async () => {
        window.history.replaceState({ __NA: true }, "", window.location.href)
        const push = vi.spyOn(window.history, "pushState")
        renderHook(() => useCloseOnBack(true, vi.fn()))
        await waitFor(() => expect(push).toHaveBeenCalledTimes(1))
        const [state, , url] = push.mock.calls[0]!
        expect(state).toMatchObject({ __NA: true })
        expect(state).not.toHaveProperty(CLOSE_ON_BACK_BASE_KEY)
        expect(marked()).toBe(true)
        // A entrada de baixo (a atual antes de empilhar) recebeu a marca com o MESMO token da entrada do modal.
        const base = replaced.mock.calls.at(-1)![0] as Record<string, unknown>
        expect(base).toMatchObject({ __NA: true, [CLOSE_ON_BACK_BASE_KEY]: (state as Record<string, unknown>)[CLOSE_ON_BACK_KEY] })
        expect(base).not.toHaveProperty(CLOSE_ON_BACK_KEY)
        expect(url).toBe(window.location.href)
    })

    it("fechado, não empilha nada", async () => {
        const push = vi.spyOn(window.history, "pushState")
        renderHook(() => useCloseOnBack(false, vi.fn()))
        await new Promise((resolve) => setTimeout(resolve, 5))
        expect(push).not.toHaveBeenCalled()
    })

    it("o voltar (popstate que tira a entrada) fecha e não volta de novo", async () => {
        const onClose = vi.fn()
        const back = vi.spyOn(window.history, "back").mockImplementation(() => undefined)
        const { rerender } = renderHook(({ open }) => useCloseOnBack(open, onClose), { initialProps: { open: true } })
        await waitFor(() => expect(marked()).toBe(true))
        act(() => {
            window.history.replaceState({}, "", window.location.href)
            window.dispatchEvent(new PopStateEvent("popstate"))
        })
        expect(onClose).toHaveBeenCalledTimes(1)
        rerender({ open: false })
        expect(back).not.toHaveBeenCalled()
    })

    it("onClose que devolve false (camada interna tratou o voltar) mantém o modal e empilha a entrada de novo", async () => {
        window.history.replaceState({ __NA: true }, "", window.location.href)
        const onClose = vi.fn(() => false)
        const back = vi.spyOn(window.history, "back").mockImplementation(() => undefined)
        const { rerender } = renderHook(({ open }) => useCloseOnBack(open, onClose), { initialProps: { open: true } })
        await waitFor(() => expect(marked()).toBe(true))
        act(backToBase)
        expect(onClose).toHaveBeenCalledTimes(1)
        expect(marked()).toBe(true)
        // A entrada nova não carrega a marca da de baixo (o state do Next segue).
        expect(window.history.state).toMatchObject({ __NA: true })
        expect(window.history.state).not.toHaveProperty(CLOSE_ON_BACK_BASE_KEY)
        // A entrada empilhada de novo continua sendo consumida ao fechar por outro caminho.
        rerender({ open: false })
        expect(back).toHaveBeenCalledTimes(1)
    })

    it("onClose que devolve false num salto para outra entrada (outra rota) não escreve no histórico", async () => {
        const onClose = vi.fn(() => false)
        const back = vi.spyOn(window.history, "back").mockImplementation(() => undefined)
        renderHook(() => useCloseOnBack(true, onClose))
        await waitFor(() => expect(marked()).toBe(true))
        const push = vi.spyOn(window.history, "pushState")
        const replacesBefore = replaced.mock.calls.length
        act(() => {
            window.history.replaceState({ __NA: true, rota: "/" }, "", window.location.href)
            window.dispatchEvent(new PopStateEvent("popstate"))
        })
        expect(onClose).toHaveBeenCalledTimes(1)
        expect(push).not.toHaveBeenCalled()
        // Só a troca do próprio teste (que simula o destino).
        expect(replaced.mock.calls.length).toBe(replacesBefore + 1)
        expect(window.history.state).toEqual({ __NA: true, rota: "/" })
        expect(back).not.toHaveBeenCalled()
    })

    it("fechado por outro caminho (X, fora, Esc), consome a entrada com history.back()", async () => {
        const back = vi.spyOn(window.history, "back").mockImplementation(() => undefined)
        const { rerender } = renderHook(({ open }) => useCloseOnBack(open, vi.fn()), { initialProps: { open: true } })
        await waitFor(() => expect(marked()).toBe(true))
        rerender({ open: false })
        expect(back).toHaveBeenCalledTimes(1)
    })

    it("se outra entrada já está no topo (navegação), fechar não volta", async () => {
        const back = vi.spyOn(window.history, "back").mockImplementation(() => undefined)
        const { unmount } = renderHook(() => useCloseOnBack(true, vi.fn()))
        await waitFor(() => expect(marked()).toBe(true))
        window.history.pushState({ __NA: true, outra: 1 }, "", window.location.href)
        unmount()
        expect(back).not.toHaveBeenCalled()
    })

    it("montar e desmontar na mesma volta (Strict Mode) não empilha nem volta", async () => {
        const push = vi.spyOn(window.history, "pushState")
        const back = vi.spyOn(window.history, "back").mockImplementation(() => undefined)
        const { unmount } = renderHook(() => useCloseOnBack(true, vi.fn()))
        unmount()
        await new Promise((resolve) => setTimeout(resolve, 5))
        expect(push).not.toHaveBeenCalled()
        expect(back).not.toHaveBeenCalled()
    })
})
