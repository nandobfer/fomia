/**
 * @vitest-environment happy-dom
 */
import { afterEach, describe, expect, it, vi } from "vitest"
import { act, cleanup, renderHook, waitFor } from "@testing-library/react"
import { CLOSE_ON_BACK_KEY, useCloseOnBack } from "@/hooks/useCloseOnBack"

const marked = () => {
    const state: unknown = window.history.state
    return Boolean(state && typeof state === "object" && CLOSE_ON_BACK_KEY in state)
}

describe("useCloseOnBack", () => {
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
        expect(marked()).toBe(true)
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
        const onClose = vi.fn(() => false)
        const back = vi.spyOn(window.history, "back").mockImplementation(() => undefined)
        const { rerender } = renderHook(({ open }) => useCloseOnBack(open, onClose), { initialProps: { open: true } })
        await waitFor(() => expect(marked()).toBe(true))
        act(() => {
            window.history.replaceState({}, "", window.location.href)
            window.dispatchEvent(new PopStateEvent("popstate"))
        })
        expect(onClose).toHaveBeenCalledTimes(1)
        expect(marked()).toBe(true)
        // A entrada empilhada de novo continua sendo consumida ao fechar por outro caminho.
        rerender({ open: false })
        expect(back).toHaveBeenCalledTimes(1)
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
