import { expect, vi, type MockInstance } from "vitest"
import { CLOSE_ON_BACK_BASE_KEY, CLOSE_ON_BACK_KEY } from "@/hooks/useCloseOnBack"

type ReplaceState = History["replaceState"]

/** Grava (sem mudar o comportamento) cada `replaceState`: é onde o hook marca a entrada de baixo ao abrir o modal. */
export const recordReplaceState = (): MockInstance<ReplaceState> => vi.spyOn(window.history, "replaceState")

/**
 * O navegador volta UMA entrada: da do modal para a de baixo, com o state que o PRÓPRIO hook gravou nela (a marca
 * `CLOSE_ON_BACK_BASE_KEY` com o mesmo token da entrada do modal). A marca não é fabricada aqui: se o hook deixar de
 * gravá-la, o teste falha.
 */
export function backToBase(replace: MockInstance<ReplaceState>) {
    const token = (window.history.state as Record<string, unknown>)[CLOSE_ON_BACK_KEY]
    expect(token, "a entrada do modal está no topo").toBeTruthy()
    const written = [...replace.mock.calls]
        .reverse()
        .map(([state]) => state as unknown)
        .find((state) => Boolean(state && typeof state === "object" && (state as Record<string, unknown>)[CLOSE_ON_BACK_BASE_KEY] === token))
    expect(written, "o hook marcou a entrada de baixo com o token da entrada do modal").toBeTruthy()
    window.history.replaceState(written, "", window.location.href)
    window.dispatchEvent(new PopStateEvent("popstate"))
}
