/**
 * @vitest-environment happy-dom
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { QueryClient } from "@tanstack/react-query"
import { framerMotionMock } from "../helpers/framer-motion"
import { fakeApi, fakeApiState, pantryItem, resetFakeApi, submissionDto, withQuery } from "../helpers/despensa-api"

/** A etapa da lista saindo (troca para a conferência): o dublê só desmonta, então a saída é simulada aqui. */
const presence = vi.hoisted(() => ({ present: true }))
vi.mock("framer-motion", () => ({ ...framerMotionMock(), useIsPresent: () => presence.present }))
vi.mock("@/lib/api", async (original) => ({ ...(await original<typeof import("@/lib/api")>()), api: fakeApi }))
vi.mock("@/lib/pusher/client", () => ({ isPusherClientAvailable: () => false, acquireChannel: vi.fn(), releaseChannel: vi.fn() }))

const { MinhaDespensaScreen } = await import("@/features/despensa/components/MinhaDespensaScreen")
const { SUBMISSION_DOCK_CLASS } = await import("@/features/despensa/components/SubmissionDock")
const { pantryKeys } = await import("@/features/despensa/hooks/usePantry")
const { CLOSE_ON_BACK_KEY } = await import("@/hooks/useCloseOnBack")
const history = await import("../helpers/history")

/** Gravação dos `replaceState` do teste atual (a marca da entrada de baixo vem do hook, não do teste). */
let replaced: ReturnType<typeof history.recordReplaceState>
/** O navegador volta UMA entrada: da do modal para a de baixo, como o hook a gravou. */
const backToBase = () => history.backToBase(replaced)
/** Salto pelo menu do histórico para outra entrada (outra rota), pulando a de baixo. */
const jumpElsewhere = () => {
    window.history.replaceState({ __NA: true, outra: "inicio" }, "", window.location.href)
    window.dispatchEvent(new PopStateEvent("popstate"))
}

const FOTO = { id: "f1", tipo: "embalagem" as const, nome: "frente.jpg", mediaType: "image/jpeg", codigos: [], itemNota: null }
const client = () => new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
const renderScreen = (qc = client()) => {
    render(withQuery(<MinhaDespensaScreen userId="u1" />, qc))
    return qc
}
const fab = () => screen.getByTestId("submission-fab")
/** Abre o modal com o envio já carregado (sem `loaded: false`, abre no estado em que estiver). */
const openComposer = async ({ loaded = true }: { loaded?: boolean } = {}) => {
    if (loaded) await waitFor(() => expect(screen.getByTestId("submission-dock").getAttribute("data-state")).toBe("envio"))
    fireEvent.click(await screen.findByTestId("submission-fab"))
    return screen.findByRole("dialog")
}
const closeByX = async (dialog: HTMLElement) => {
    fireEvent.click(within(dialog).getByRole("button", { name: "Fechar" }))
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
}
const field = () => screen.getByLabelText("O que você comprou?") as HTMLTextAreaElement
const pushedByModal = (spy: ReturnType<typeof vi.spyOn>) => spy.mock.calls.filter(([state]) => Boolean(state && typeof state === "object" && CLOSE_ON_BACK_KEY in state))

describe("Minha despensa: envio no modal do FAB (FOM-12)", () => {
    beforeEach(() => {
        resetFakeApi()
        replaced = history.recordReplaceState()
        fakeApiState.items = [pantryItem({ id: "a", nome: "Arroz", quantidade: 2, embalagem: "pacote", conteudoValor: 5, conteudoUnidade: "kg", categorias: ["Grãos"] })]
    })
    afterEach(() => {
        cleanup()
        vi.restoreAllMocks()
        presence.present = true
    })

    it("etapa da lista saindo (animação para a conferência): o modal fecha na hora, sem ficar por cima da etapa nova", async () => {
        const qc = client()
        const view = render(withQuery(<MinhaDespensaScreen userId="u1" />, qc))
        await openComposer()
        presence.present = false
        view.rerender(withQuery(<MinhaDespensaScreen userId="u1" />, qc))
        await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
    })

    it("a tela começa no cabeçalho e na lista: sem o campo nem os botões do envio; o FAB fica no fim, no dock", async () => {
        renderScreen()
        await screen.findByRole("button", { name: "Abrir Arroz" })
        expect(screen.queryByLabelText("O que você comprou?")).toBeNull()
        expect(screen.queryByRole("button", { name: "Adicionar produto" })).toBeNull()
        expect(screen.queryByRole("button", { name: "Enviar nota" })).toBeNull()
        const list = screen.getByTestId("list-screen")
        const [header, pantryList, dock] = Array.from(list.children)
        expect(header!.textContent).toContain("Minha despensa")
        expect(within(pantryList as HTMLElement).getByLabelText("Buscar na despensa")).toBeTruthy()
        expect(dock).toBe(screen.getByTestId("submission-dock"))
        expect(dock!.contains(fab())).toBe(true)
        expect(fab().getAttribute("aria-label")).toBe("Adicionar à despensa")
        expect(fab().getAttribute("aria-haspopup")).toBe("dialog")
        expect(fab().getAttribute("aria-expanded")).toBe("false")
    })

    it("dock: base da tela e preso ao rolar, sem somar a área segura de novo; a lista é uma coluna com a altura útil", async () => {
        renderScreen()
        const dock = await screen.findByTestId("submission-dock")
        const classes = SUBMISSION_DOCK_CLASS.split(/\s+/)
        expect(classes).toEqual(expect.arrayContaining(["sticky", "bottom-4", "mt-auto", "pointer-events-none", "flex", "justify-end"]))
        expect(SUBMISSION_DOCK_CLASS).not.toContain("env(")
        expect(SUBMISSION_DOCK_CLASS).not.toContain("fixed")
        expect(dock.className).toBe(SUBMISSION_DOCK_CLASS)
        expect(fab().className).toContain("pointer-events-auto")
        expect(screen.getByTestId("list-screen").className.split(/\s+/)).toEqual(expect.arrayContaining(["min-h-full", "flex-1", "flex-col"]))
        expect(screen.getByTestId("step-list").className.split(/\s+/)).toEqual(expect.arrayContaining(["min-h-full", "flex", "flex-col"]))
    })

    it("o FAB abre o modal com o campo e os dois botões, um por linha", async () => {
        renderScreen()
        const dialog = await openComposer()
        expect(within(dialog).getByText("Adicionar à despensa")).toBeTruthy()
        expect(within(dialog).getByLabelText("O que você comprou?")).toBeTruthy()
        const actions = within(dialog).getByTestId("composer-photo-actions")
        expect(actions.className.split(/\s+/)).toEqual(expect.arrayContaining(["flex", "flex-col"]))
        for (const name of ["Adicionar produto", "Enviar nota"]) {
            const button = within(dialog).getByRole("button", { name })
            expect(button.className).toContain("w-full")
            expect(actions.contains(button)).toBe(true)
        }
        // O foco inicial não cai no campo (expandiria e abriria o teclado do celular).
        expect(field().getAttribute("rows")).toBe("1")
    })

    it("fechar pelo X ou Esc não perde o texto nem a busca da lista; o foco volta ao FAB", async () => {
        renderScreen()
        await screen.findByRole("button", { name: "Abrir Arroz" })
        fireEvent.change(screen.getByLabelText("Buscar na despensa"), { target: { value: "arr" } })
        let dialog = await openComposer()
        fireEvent.change(field(), { target: { value: "comprei arroz" } })
        await closeByX(dialog)
        await waitFor(() => expect(document.activeElement).toBe(fab()))
        expect((screen.getByLabelText("Buscar na despensa") as HTMLInputElement).value).toBe("arr")
        // Com conteúdo, o FAB avisa que há um envio em andamento.
        expect(fab().getAttribute("aria-label")).toBe("Adicionar à despensa (envio em andamento)")
        expect(screen.getByTestId("fab-indicator-andamento")).toBeTruthy()

        dialog = await openComposer()
        expect(field().value).toBe("comprei arroz")
        expect(field().getAttribute("rows")).toBe("4")
        fireEvent.keyDown(dialog, { key: "Escape" })
        await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())

        await openComposer()
        expect(field().value).toBe("comprei arroz")
    })

    it("toque fora (no overlay do painel real) fecha sem perder o texto nem a busca, com o foco de volta ao FAB", async () => {
        renderScreen()
        await screen.findByRole("button", { name: "Abrir Arroz" })
        fireEvent.change(screen.getByLabelText("Buscar na despensa"), { target: { value: "arr" } })
        const dialog = await openComposer()
        fireEvent.change(field(), { target: { value: "comprei feijão" } })
        const overlay = Array.from(document.body.querySelectorAll<HTMLElement>("[data-state='open']")).find((element) => element.className.includes("bg-black/80"))!
        expect(overlay.contains(dialog)).toBe(false)
        // O Radix registra o "fora" numa volta seguinte do loop depois de abrir.
        await act(async () => new Promise((resolve) => setTimeout(resolve, 0)))
        // Um toque de verdade: o Radix adia o "fora" do botão principal até o clique que fecha o gesto.
        fireEvent.pointerDown(overlay, { button: 0, pointerType: "touch" })
        fireEvent.pointerUp(overlay, { button: 0, pointerType: "touch" })
        fireEvent.click(overlay, { button: 0 })
        await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
        await waitFor(() => expect(document.activeElement).toBe(fab()))
        expect((screen.getByLabelText("Buscar na despensa") as HTMLInputElement).value).toBe("arr")
        await openComposer()
        expect(field().value).toBe("comprei feijão")
    })

    it("Ler com IA que falha no envio (sem rede) não fecha o modal: o texto fica pronto para tentar de novo", async () => {
        const post = fakeApi.post as unknown as { mockImplementationOnce: (impl: (url: string, body?: unknown) => Promise<unknown>) => void }
        let fail: () => void = () => undefined
        const gate = new Promise<void>((resolve) => {
            fail = resolve
        })
        post.mockImplementationOnce(async (url, body) => {
            fakeApiState.calls.push({ method: "post", url, body })
            await gate
            throw new Error("Network Error")
        })
        renderScreen()
        const dialog = await openComposer()
        fireEvent.change(field(), { target: { value: "comprei arroz" } })
        fireEvent.click(within(dialog).getByRole("button", { name: /Ler com IA/ }))
        await waitFor(() => expect(fakeApiState.calls.some((call) => call.url === "/despensa/envio/ler")).toBe(true))
        // O pedido saindo aparece como leitura ("Lendo o envio…") até a falha.
        expect(await within(dialog).findByText(/Lendo o envio/)).toBeTruthy()
        await act(async () => fail())
        await waitFor(() => expect((within(dialog).getByRole("button", { name: /Ler com IA/ }) as HTMLButtonElement).disabled).toBe(false))
        expect(screen.getByRole("dialog")).toBe(dialog)
        expect(field().value).toBe("comprei arroz")
    })

    it("voltar com a confirmação de descarte aberta fecha só ela; o segundo voltar fecha o modal", async () => {
        fakeApiState.submission = submissionDto({ texto: "comprei arroz" })
        const push = vi.spyOn(window.history, "pushState")
        const back = vi.spyOn(window.history, "back").mockImplementation(() => undefined)
        renderScreen()
        const dialog = await openComposer()
        await waitFor(() => expect(pushedByModal(push)).toHaveLength(1))
        fireEvent.click(within(dialog).getByRole("button", { name: "Descartar envio" }))
        await screen.findByRole("alertdialog")
        // A confirmação não empilha entrada própria: o histórico tem uma só, a do modal.
        await new Promise((resolve) => setTimeout(resolve, 5))
        expect(pushedByModal(push)).toHaveLength(1)
        // 1º voltar: o navegador tira a entrada do modal; fecha só a confirmação e a entrada volta.
        act(backToBase)
        await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull())
        expect(screen.getByRole("dialog")).toBe(dialog)
        expect(field().value).toBe("comprei arroz")
        expect(fakeApiState.calls.some((call) => call.method === "delete")).toBe(false)
        expect(pushedByModal(push)).toHaveLength(2)
        // 2º voltar: tira a entrada do modal, que fecha (a proteção continuou valendo).
        act(backToBase)
        await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
        expect(back).not.toHaveBeenCalled()
        await openComposer()
        expect(field().value).toBe("comprei arroz")
    })

    it("salto pelo histórico para outra rota com a confirmação aberta não escreve no histórico (o Avançar continua)", async () => {
        fakeApiState.submission = submissionDto({ texto: "comprei arroz" })
        const push = vi.spyOn(window.history, "pushState")
        const replace = vi.spyOn(window.history, "replaceState")
        const back = vi.spyOn(window.history, "back").mockImplementation(() => undefined)
        renderScreen()
        const dialog = await openComposer()
        await waitFor(() => expect(pushedByModal(push)).toHaveLength(1))
        fireEvent.click(within(dialog).getByRole("button", { name: "Descartar envio" }))
        await screen.findByRole("alertdialog")
        await new Promise((resolve) => setTimeout(resolve, 5))
        const pushes = push.mock.calls.length
        // A única troca esperada é a do próprio teste, que simula o destino.
        const replaces = replace.mock.calls.length + 1
        act(jumpElsewhere)
        await new Promise((resolve) => setTimeout(resolve, 5))
        // Nada empilhado nem trocado depois do salto: a entrada de destino e as à frente ficam como estavam.
        expect(push.mock.calls.length).toBe(pushes)
        expect(replace.mock.calls.length).toBe(replaces)
        expect((window.history.state as Record<string, unknown>).outra).toBe("inicio")
        expect(back).not.toHaveBeenCalled()
    })

    it("voltar com o descarte pendente não fecha a confirmação nem o modal; a proteção do voltar continua", async () => {
        fakeApiState.submission = submissionDto({ texto: "comprei arroz" })
        let finish: () => void = () => undefined
        const gate = new Promise<void>((resolve) => {
            finish = resolve
        })
        const del = fakeApi.delete as unknown as { mockImplementationOnce: (impl: (url: string) => Promise<unknown>) => void }
        del.mockImplementationOnce(async (url) => {
            fakeApiState.calls.push({ method: "delete", url })
            await gate
            fakeApiState.submission = null
            return { data: { success: true, data: null } }
        })
        const push = vi.spyOn(window.history, "pushState")
        const back = vi.spyOn(window.history, "back").mockImplementation(() => undefined)
        renderScreen()
        const dialog = await openComposer()
        await waitFor(() => expect(pushedByModal(push)).toHaveLength(1))
        fireEvent.click(within(dialog).getByRole("button", { name: "Descartar envio" }))
        const confirm = await screen.findByRole("alertdialog")
        fireEvent.click(within(confirm).getByRole("button", { name: "Descartar" }))
        await waitFor(() => expect(fakeApiState.calls.some((call) => call.method === "delete")).toBe(true))
        act(backToBase)
        // Pendente: a confirmação (com o progresso) e o modal ficam; a entrada do modal volta ao histórico.
        expect(screen.getByRole("alertdialog")).toBe(confirm)
        // O modal fica por baixo (o leitor de tela só vê a confirmação por cima).
        expect(dialog.isConnected).toBe(true)
        expect(pushedByModal(push)).toHaveLength(2)
        await act(async () => finish())
        await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull())
        expect(screen.getByRole("dialog")).toBe(dialog)
        expect(back).not.toHaveBeenCalled()
    })

    it("conferência chegando com o modal e a confirmação abertos: a única entrada do histórico é consumida", async () => {
        fakeApiState.submission = submissionDto({ texto: "comprei arroz" })
        const push = vi.spyOn(window.history, "pushState")
        const back = vi.spyOn(window.history, "back").mockImplementation(() => undefined)
        const qc = renderScreen()
        const dialog = await openComposer()
        await waitFor(() => expect(pushedByModal(push)).toHaveLength(1))
        fireEvent.click(within(dialog).getByRole("button", { name: "Descartar envio" }))
        await screen.findByRole("alertdialog")
        await new Promise((resolve) => setTimeout(resolve, 5))
        fakeApiState.submission = submissionDto({ status: "conferencia", propostas: [] })
        await act(() => qc.refetchQueries({ queryKey: pantryKeys.submission }))
        expect(await screen.findByText("Conferência")).toBeTruthy()
        await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull())
        expect(screen.queryByRole("dialog")).toBeNull()
        // Uma entrada empilhada, uma consumida: o próximo voltar sai da despensa, sem entrada órfã.
        expect(pushedByModal(push)).toHaveLength(1)
        expect(back).toHaveBeenCalledTimes(1)
    })

    it("fechar sem conteúdo e reabrir mostra o envio compacto", async () => {
        renderScreen()
        const dialog = await openComposer()
        fireEvent.focus(field())
        expect(field().getAttribute("rows")).toBe("4")
        await closeByX(dialog)
        await openComposer()
        expect(field().getAttribute("rows")).toBe("1")
        expect(screen.getByRole("button", { name: "Adicionar produto" })).toBeTruthy()
    })

    it("fotos subindo com o modal fechado: a fila continua e as duas sobem no mesmo rascunho", async () => {
        fakeApiState.submission = submissionDto({ texto: "x" })
        let release: () => void = () => undefined
        fakeApiState.uploadGate = new Promise<void>((resolve) => {
            release = resolve
        })
        renderScreen()
        const dialog = await openComposer()
        const gallery = within(dialog).getAllByTestId("photo-picker-gallery")[0]!
        fireEvent.change(gallery, { target: { files: [new File([new Uint8Array(4)], "a.jpg", { type: "image/jpeg" }), new File([new Uint8Array(4)], "b.jpg", { type: "image/jpeg" })] } })
        await waitFor(() => expect(fakeApiState.calls.filter((call) => call.url === "/despensa/envio/fotos")).toHaveLength(1))
        await closeByX(dialog)
        await act(async () => release())
        await waitFor(() => expect(fakeApiState.calls.filter((call) => call.url === "/despensa/envio/fotos")).toHaveLength(2))
        expect(fakeApiState.calls.filter((call) => call.url === "/despensa/envio/fotos").map((call) => (call.body as FormData).get("envioId"))).toEqual(["s1", "s1"])
        await openComposer()
        expect(screen.getByRole("button", { name: /Ler com IA/ })).toBeTruthy()
    })

    it("voltar do aparelho fecha o modal; fechar pelo X consome a entrada do histórico uma vez só", async () => {
        const push = vi.spyOn(window.history, "pushState")
        const back = vi.spyOn(window.history, "back").mockImplementation(() => undefined)
        renderScreen()
        await openComposer()
        await waitFor(() => expect(pushedByModal(push)).toHaveLength(1))
        // O voltar tira a entrada do modal (o topo deixa de ser ela) e o `popstate` fecha.
        act(backToBase)
        await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
        expect(back).not.toHaveBeenCalled()

        const dialog = await openComposer()
        await waitFor(() => expect(pushedByModal(push)).toHaveLength(2))
        await closeByX(dialog)
        expect(back).toHaveBeenCalledTimes(1)
    })

    it("Ler com IA mantém o modal lendo; fechado, o FAB mostra a leitura; erro mantém o modal com Tentar novamente", async () => {
        fakeApiState.submission = submissionDto({ texto: "comprei arroz" })
        const qc = renderScreen()
        let dialog = await openComposer()
        fireEvent.click(within(dialog).getByRole("button", { name: /Ler com IA/ }))
        expect(await within(dialog).findByText(/Lendo o envio/)).toBeTruthy()
        expect(screen.getByRole("dialog")).toBe(dialog)
        await closeByX(dialog)
        await waitFor(() => expect(fab().getAttribute("aria-label")).toBe("Adicionar à despensa (lendo o envio)"))
        expect(screen.getByTestId("fab-indicator-lendo")).toBeTruthy()

        dialog = await openComposer()
        fakeApiState.submission = submissionDto({ status: "erro", texto: "comprei arroz", erro: "Não foi possível ler o envio." })
        await act(() => qc.refetchQueries({ queryKey: pantryKeys.submission }))
        expect(await within(dialog).findByText("Não foi possível ler o envio.")).toBeTruthy()
        expect(within(dialog).getByRole("button", { name: /Tentar novamente/ })).toBeTruthy()
        expect(screen.getByRole("dialog")).toBe(dialog)
    })

    it("leitura que grava direto (o envio some) fecha o modal", async () => {
        fakeApiState.submission = submissionDto({ status: "processando", texto: "" })
        const qc = renderScreen()
        const dialog = await openComposer()
        expect(within(dialog).getByText(/Lendo o envio/)).toBeTruthy()
        fakeApiState.submission = null
        await act(() => qc.refetchQueries({ queryKey: pantryKeys.submission }))
        await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
        expect(fab().getAttribute("aria-label")).toBe("Adicionar à despensa")
    })

    it("conferência que chega com o modal aberto: o modal fecha e a conferência ocupa a tela", async () => {
        fakeApiState.submission = submissionDto({ status: "processando", texto: "x" })
        const qc = renderScreen()
        await openComposer()
        fakeApiState.submission = submissionDto({ status: "conferencia", propostas: [] })
        await act(() => qc.refetchQueries({ queryKey: pantryKeys.submission }))
        expect(await screen.findByText("Conferência")).toBeTruthy()
        await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
        expect(screen.queryByTestId("submission-fab")).toBeNull()
    })

    it("rascunho carregado com fotos: o modal começa fechado e o FAB mostra o ponto", async () => {
        fakeApiState.submission = submissionDto({ fotos: [FOTO] })
        renderScreen()
        await screen.findByRole("button", { name: "Abrir Arroz" })
        await waitFor(() => expect(fab().getAttribute("aria-label")).toBe("Adicionar à despensa (envio em andamento)"))
        expect(screen.queryByRole("dialog")).toBeNull()
    })

    it("envio que não carrega: o FAB abre o modal com o erro e Tentar novamente", async () => {
        fakeApiState.failSubmission = true
        renderScreen()
        const dialog = await openComposer({ loaded: false })
        expect(await within(dialog).findByText("Não foi possível carregar o envio")).toBeTruthy()
        fakeApiState.failSubmission = false
        fireEvent.click(within(dialog).getByRole("button", { name: /Tentar/ }))
        expect(await screen.findByLabelText("O que você comprou?")).toBeTruthy()
    })
})
