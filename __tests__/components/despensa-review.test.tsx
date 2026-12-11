/**
 * @vitest-environment happy-dom
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { framerMotionMock } from "../helpers/framer-motion"
import { fakeApi, fakeApiState, pantryItem, resetFakeApi, reviewItem, submissionDto, withQuery } from "../helpers/despensa-api"

/** `keepExiting`: o `AnimatePresence` mantém na página os filhos que saíram (como durante a animação de saída). */
const presence = vi.hoisted(() => ({ keepExiting: false }))
vi.mock("framer-motion", async () => {
    const React = await import("react")
    function KeepingPresence({ children }: { children: React.ReactNode }) {
        const previous = React.useRef<React.ReactElement[]>([])
        const current = React.Children.toArray(children) as React.ReactElement[]
        const keys = new Set(current.map((child) => child.key))
        const shown = presence.keepExiting ? [...current, ...previous.current.filter((child) => !keys.has(child.key))] : current
        previous.current = shown
        return React.createElement(React.Fragment, null, shown)
    }
    return { ...framerMotionMock(), AnimatePresence: KeepingPresence }
})
vi.mock("@/lib/api", async (original) => ({ ...(await original<typeof import("@/lib/api")>()), api: fakeApi }))
/** A tremida de erro (`shakeOnError`) é conferida pela chamada; o movimento em si fica no teste dos helpers. */
const feedback = vi.hoisted(() => ({ shake: vi.fn() }))
vi.mock("@/components/motion/useShake", () => ({ useShake: () => [{ current: null }, feedback.shake], usePulse: () => [{ current: null }, () => undefined] }))

const { ReviewPanel, reviewDisplayOrder, reviewSummary } = await import("@/features/despensa/components/ReviewPanel")

const FOTOS = [
    { id: "n1", tipo: "nota" as const, nome: "nota.jpg", mediaType: "image/jpeg", codigos: [], itemNota: null },
    { id: "e1", tipo: "embalagem" as const, nome: "verso.jpg", mediaType: "image/jpeg", codigos: [], itemNota: null },
    { id: "e2", tipo: "embalagem" as const, nome: "frente.jpg", mediaType: "image/jpeg", codigos: [], itemNota: null },
    { id: "e3", tipo: "embalagem" as const, nome: "cafe.jpg", mediaType: "image/jpeg", codigos: [], itemNota: null },
]
const renderPanel = (propostas = [reviewItem()], existing = [pantryItem({ nome: "Arroz", quantidade: 2, embalagem: "pacote", conteudoValor: 500, conteudoUnidade: "g" })]) =>
    render(withQuery(<ReviewPanel submission={submissionDto({ status: "conferencia", propostas, fotos: FOTOS })} existing={existing} categories={["Grãos"]} />))
/** Abre a edição completa do item (cartão → painel) e devolve o painel. */
const openEditor = async (nome: string) => {
    fireEvent.click(screen.getByRole("button", { name: `Editar ${nome}` }))
    return screen.findByRole("dialog")
}
const cardNames = () => screen.getAllByRole("button", { name: /^Editar / }).map((card) => card.getAttribute("aria-label"))
const savedBody = () => fakeApiState.calls.find((call) => call.url === "/despensa/envio/salvar")?.body as { id: string; revisao: number; itens: { nome: string; quantidade: number; fotos: string[] }[] } | undefined

describe("Conferência", () => {
    beforeEach(resetFakeApi)
    afterEach(cleanup)

    it("avisa a soma com o item existente e o item que não está na nota", () => {
        renderPanel([reviewItem(), reviewItem({ nome: "Sabão", quantidade: 1, embalagem: "unidade", conteudoValor: null, conteudoUnidade: null, foraDaNota: true })])
        expect(screen.getByText("Será somado a Arroz (2 pacotes de 500 g)")).toBeTruthy()
        expect(screen.getByText("Não está na nota")).toBeTruthy()
    })

    it("itens repetidos no envio avisam a soma entre si", () => {
        renderPanel([reviewItem({ nome: "Leite", quantidade: 1, embalagem: "caixa", conteudoValor: 1, conteudoUnidade: "l" }), reviewItem({ nome: "leite", quantidade: 2, embalagem: "caixa", conteudoValor: 1000, conteudoUnidade: "ml" })], [])
        expect(screen.getByText("Será somado a Leite (1 caixa de 1 L)")).toBeTruthy()
    })

    it("item incompleto fica destacado e impede salvar (edição vale na hora)", async () => {
        renderPanel()
        expect(screen.getByTestId("review-summary").textContent).toBe("1 item")
        const panel = await openEditor("Arroz")
        fireEvent.change(within(panel).getByLabelText("Nome"), { target: { value: "" } })
        fireEvent.click(within(panel).getByRole("button", { name: "Concluir" }))
        await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
        const save = screen.getByRole("button", { name: "Salvar na despensa" }) as HTMLButtonElement
        expect(save.disabled).toBe(true)
        expect(screen.getByText("Complete os itens destacados para salvar.")).toBeTruthy()
        expect(screen.getByTestId("review-summary").textContent).toBe("1 item · 1 incompleto")
        expect(screen.getByRole("button", { name: "Editar Item sem nome" }).getAttribute("data-invalid")).toBe("true")
    })

    it("quantidade zero também impede salvar", async () => {
        renderPanel()
        const panel = await openEditor("Arroz")
        fireEvent.change(within(panel).getByLabelText("Embalagens"), { target: { value: "0" } })
        fireEvent.click(within(panel).getByRole("button", { name: "Concluir" }))
        await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
        expect((screen.getByRole("button", { name: "Salvar na despensa" }) as HTMLButtonElement).disabled).toBe(true)
    })

    it("incompletos primeiro, ordem calculada só na abertura; o salvar segue a ordem da IA", async () => {
        const propostas = [reviewItem({ nome: "Arroz" }), reviewItem({ nome: "Leite", quantidade: 0 }), reviewItem({ nome: "Feijão", quantidade: 1 }), reviewItem({ nome: "", quantidade: 2 })]
        renderPanel(propostas, [])
        expect(screen.getByTestId("review-summary").textContent).toBe("4 itens · 2 incompletos")
        expect(cardNames()).toEqual(["Editar Leite", "Editar Item sem nome", "Editar Arroz", "Editar Feijão"])
        // Completar os dois não reordena nada.
        let panel = await openEditor("Leite")
        fireEvent.change(within(panel).getByLabelText("Embalagens"), { target: { value: "1" } })
        fireEvent.click(within(panel).getByRole("button", { name: "Concluir" }))
        await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
        panel = await openEditor("Item sem nome")
        fireEvent.change(within(panel).getByLabelText("Nome"), { target: { value: "Ovos" } })
        fireEvent.click(within(panel).getByRole("button", { name: "Concluir" }))
        await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
        expect(screen.getByTestId("review-summary").textContent).toBe("4 itens")
        expect(cardNames()).toEqual(["Editar Leite", "Editar Ovos", "Editar Arroz", "Editar Feijão"])
        fireEvent.click(screen.getByRole("button", { name: "Salvar na despensa" }))
        await waitFor(() => expect(savedBody()).toBeTruthy())
        expect(savedBody()!.itens.map((item) => item.nome)).toEqual(["Arroz", "Leite", "Feijão", "Ovos"])
    })

    it("remove um item da conferência e salva o resto (decimais com vírgula)", async () => {
        renderPanel([reviewItem(), reviewItem({ nome: "Feijão", quantidade: 1 })])
        let panel = await openEditor("Arroz")
        fireEvent.click(within(panel).getByRole("button", { name: "Remover da conferência" }))
        await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
        expect(screen.queryByRole("button", { name: "Editar Arroz" })).toBeNull()
        panel = await openEditor("Feijão")
        fireEvent.change(within(panel).getByLabelText("Embalagens"), { target: { value: "1,5" } })
        fireEvent.click(within(panel).getByRole("button", { name: "Concluir" }))
        await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
        fireEvent.click(screen.getByRole("button", { name: "Salvar na despensa" }))
        await waitFor(() => expect(savedBody()).toBeTruthy())
        const body = savedBody()!
        expect(body).toMatchObject({ id: "s1", revisao: 3 })
        expect(body.itens.map((item) => [item.nome, item.quantidade])).toEqual([["Feijão", 1.5]])
    })

    it("corrige as fotos do item: tira a errada, usa outra e escolhe a capa", async () => {
        renderPanel([reviewItem({ fotos: ["e1", "e3"] })], [])
        await openEditor("Arroz")
        expect(screen.queryByRole("button", { name: "Usar nota.jpg neste item" })).toBeNull()
        fireEvent.click(screen.getByRole("button", { name: "Tirar cafe.jpg deste item" }))
        fireEvent.click(screen.getByRole("button", { name: "Usar frente.jpg neste item" }))
        fireEvent.click(screen.getByRole("button", { name: "Usar frente.jpg como capa" }))
        fireEvent.click(screen.getByRole("button", { name: "Concluir" }))
        await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
        fireEvent.click(screen.getByRole("button", { name: "Salvar na despensa" }))
        await waitFor(() => expect(savedBody()).toBeTruthy())
        expect(savedBody()!.itens[0]!.fotos).toEqual(["e2", "e1"])
    })

    it("salvar falha: a barra de ações treme e a conferência continua; salvar certo não treme", async () => {
        feedback.shake.mockReset()
        fakeApi.post.mockImplementationOnce(async (url: string, body?: unknown) => {
            fakeApiState.calls.push({ method: "post", url, body })
            throw Object.assign(new Error("500"), { isAxiosError: true, response: { status: 500, data: { success: false, error: "Falha" } } })
        })
        renderPanel()
        fireEvent.click(screen.getByRole("button", { name: "Salvar na despensa" }))
        await waitFor(() => expect(feedback.shake).toHaveBeenCalledTimes(1))
        expect(screen.getByTestId("review-panel")).toBeTruthy()
        await waitFor(() => expect((screen.getByRole("button", { name: "Salvar na despensa" }) as HTMLButtonElement).disabled).toBe(false))
        fireEvent.click(screen.getByRole("button", { name: "Salvar na despensa" }))
        await waitFor(() => expect(fakeApiState.calls.filter((call) => call.url === "/despensa/envio/salvar")).toHaveLength(2))
        expect(feedback.shake).toHaveBeenCalledTimes(1)
    })

    it("resumo e ordem: funções puras", () => {
        expect(reviewSummary(1, 0)).toBe("1 item")
        expect(reviewSummary(3, 1)).toBe("3 itens · 1 incompleto")
        expect(reviewSummary(3, 2)).toBe("3 itens · 2 incompletos")
        const ok = reviewItem({ chave: "a" })
        const bad = reviewItem({ chave: "b", embalagem: "x" as "pacote" })
        expect(reviewDisplayOrder([ok, bad])).toEqual(["b", "a"])
    })

    it("barra de ações presa à base", () => {
        renderPanel()
        const bar = screen.getByTestId("review-action-bar")
        expect(bar.className).toContain("sticky")
        expect(bar.className).toContain("bottom-0")
        // Lista curta: a conferência ocupa a altura (`flex-1` dentro do contêiner `min-h-full`) e `mt-auto` leva a barra à base.
        expect(bar.className.split(/\s+/)).toContain("mt-auto")
        expect(screen.getByTestId("review-panel").className.split(/\s+/)).toEqual(expect.arrayContaining(["flex", "flex-1", "flex-col"]))
        expect(bar.parentElement).toBe(screen.getByTestId("review-panel"))
        expect(within(bar).getByRole("button", { name: "Cancelar" }).className).toContain("h-11")
        expect(within(bar).getByRole("button", { name: "Salvar na despensa" }).className).toContain("h-11")
    })

    it("erro do schema fora de nome, embalagens, tipo e conteúdo destaca o cartão e explica o campo (mesma regra do salvar)", async () => {
        renderPanel()
        const panel = await openEditor("Arroz")
        const categoria = within(panel).getByLabelText("Categorias")
        fireEvent.change(categoria, { target: { value: "x".repeat(41) } })
        fireEvent.click(within(panel).getByRole("button", { name: /Adicionar$/ }))
        expect(within(panel).getByText("Revise as categorias (até 20, com até 40 caracteres cada).")).toBeTruthy()
        fireEvent.click(within(panel).getByRole("button", { name: "Concluir" }))
        await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
        const card = screen.getByRole("button", { name: "Editar Arroz" })
        expect(card.getAttribute("data-invalid")).toBe("true")
        expect(within(card).getByText("Revise as categorias (até 20, com até 40 caracteres cada).")).toBeTruthy()
        expect(screen.getByTestId("review-summary").textContent).toBe("1 item · 1 incompleto")
        expect((screen.getByRole("button", { name: "Salvar na despensa" }) as HTMLButtonElement).disabled).toBe(true)
    })

    it("controles da edição com 44 px no celular", async () => {
        renderPanel([reviewItem({ categorias: ["Grãos"], nutricionalExtra: [{ nome: "Ferro", valor: 1, unidade: "mg" }] })])
        const panel = await openEditor("Arroz")
        const h11 = (element: HTMLElement) => expect(element.className.split(/\s+/)).toContain("h-11")
        for (const label of ["Nome", "Embalagens", "Tipo de embalagem", "Conteúdo de cada embalagem", "Unidade do conteúdo", "Marca", "Código de barras", "Categorias", "Porção", "Unidade da porção", "Valor"]) within(panel).getAllByLabelText(label).forEach(h11)
        h11(within(panel).getByRole("button", { name: /Adicionar$/ }))
        h11(within(panel).getByRole("button", { name: "Remover Grãos" }))
        h11(within(panel).getByRole("button", { name: "Remover Ferro" }))
    })

    it("fechar a edição devolve o foco ao cartão tocado, mesmo sem foco prévio (Concluir e Esc)", async () => {
        renderPanel([reviewItem({ nome: "Arroz" }), reviewItem({ nome: "Feijão", quantidade: 1 })])
        const feijao = screen.getByRole("button", { name: "Editar Feijão" })
        // Toque sem foco no botão (como no Safari): o foco está em outro controle ao abrir.
        screen.getByRole("button", { name: "Editar Arroz" }).focus()
        let panel = await openEditor("Feijão")
        fireEvent.click(within(panel).getByRole("button", { name: "Concluir" }))
        await waitFor(() => expect(document.activeElement).toBe(feijao))
        ;(document.activeElement as HTMLElement).blur()
        panel = await openEditor("Feijão")
        fireEvent.keyDown(document.activeElement ?? panel, { key: "Escape" })
        await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
        await waitFor(() => expect(document.activeElement).toBe(feijao))
    })

    it("item removido foca a conferência, mesmo com o cartão ainda na página durante a saída", async () => {
        presence.keepExiting = true
        try {
            renderPanel([reviewItem({ nome: "Arroz" }), reviewItem({ nome: "Feijão", quantidade: 1 })])
            const feijao = screen.getByRole("button", { name: "Editar Feijão" })
            feijao.focus()
            const panel = await openEditor("Feijão")
            fireEvent.click(within(panel).getByRole("button", { name: "Remover da conferência" }))
            await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
            expect(feijao.isConnected).toBe(true)
            await waitFor(() => expect(document.activeElement).toBe(screen.getByTestId("review-panel")))
        } finally {
            presence.keepExiting = false
        }
    })

    it("opções abertas de tipo de embalagem, de unidade do conteúdo e de sugestão de categoria com 44 px no celular", async () => {
        renderPanel()
        const panel = await openEditor("Arroz")
        fireEvent.change(within(panel).getByLabelText("Categorias"), { target: { value: "Gr" } })
        const suggestion = await screen.findByRole("option", { name: /Grãos/ })
        expect(suggestion.className.split(/\s+/)).toContain("min-h-11")
        const unit = within(panel).getByLabelText("Unidade do conteúdo")
        fireEvent.pointerDown(unit, { button: 0, ctrlKey: false, pointerType: "mouse" })
        const options = await screen.findAllByRole("option", { name: /^(Sem conteúdo|mg|g|kg|ml|L|unidade)$/ })
        expect(options.map((option) => option.textContent)).toEqual(["Sem conteúdo", "mg", "g", "kg", "ml", "L", "unidade"])
        for (const option of options) expect(option.className.split(/\s+/)).toContain("min-h-11")
    })

    it("edita embalagens × conteúdo: 1 caixa de 20 mg vai ao servidor sem achatar", async () => {
        renderPanel([reviewItem({ nome: "Vitamina C", embalagem: "caixa", conteudoValor: 20, conteudoUnidade: "mg" })], [])
        const card = screen.getByRole("button", { name: "Editar Vitamina C" })
        expect(within(card).getByText("1 caixa de 20 mg")).toBeTruthy()
        const panel = await openEditor("Vitamina C")
        fireEvent.change(within(panel).getByLabelText("Embalagens"), { target: { value: "2" } })
        fireEvent.click(within(panel).getByRole("button", { name: "Concluir" }))
        await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
        expect(within(screen.getByRole("button", { name: "Editar Vitamina C" })).getByText("2 caixas de 20 mg")).toBeTruthy()
        fireEvent.click(screen.getByRole("button", { name: "Salvar na despensa" }))
        await waitFor(() => expect(savedBody()).toBeTruthy())
        expect(savedBody()!.itens[0]).toMatchObject({ quantidade: 2, embalagem: "caixa", conteudoValor: 20, conteudoUnidade: "mg" })
    })

    it("conteúdo sem unidade fica destacado e impede salvar", async () => {
        renderPanel([reviewItem({ conteudoUnidade: null })], [])
        const card = screen.getByRole("button", { name: "Editar Arroz" })
        expect(card.getAttribute("data-invalid")).toBe("true")
        expect(within(card).getByText("Informe o valor e a unidade do conteúdo.")).toBeTruthy()
        expect((screen.getByRole("button", { name: "Salvar na despensa" }) as HTMLButtonElement).disabled).toBe(true)
    })

    it("mesmo código de barras com outra embalagem: avisa que vale a já cadastrada", () => {
        renderPanel([reviewItem({ nome: "Arroz agulhinha", codigoBarras: "789", embalagem: "saco", conteudoValor: 1, conteudoUnidade: "kg" })], [pantryItem({ nome: "Arroz", codigoBarras: "789", quantidade: 2, embalagem: "pacote", conteudoValor: 5, conteudoUnidade: "kg" })])
        expect(screen.getByText("Será somado a Arroz (2 pacotes de 5 kg)")).toBeTruthy()
        expect(screen.getByText("Mesmo código de barras de Arroz: vale a embalagem já cadastrada (pacote de 5 kg).")).toBeTruthy()
    })

    it("sem código, conteúdo diferente não avisa soma (vira outro item)", () => {
        renderPanel([reviewItem({ conteudoValor: 5, conteudoUnidade: "kg" })])
        expect(screen.queryByText(/Será somado a/)).toBeNull()
    })

    it("cancelar descarta a conferência mostrada (id e revisão)", async () => {
        renderPanel()
        fireEvent.click(screen.getByRole("button", { name: "Cancelar" }))
        const dialog = await screen.findByRole("alertdialog")
        fireEvent.click(within(dialog).getByRole("button", { name: "Descartar" }))
        await waitFor(() => expect(fakeApiState.calls.some((call) => call.method === "delete" && call.url === "/despensa/envio?id=s1&revisao=3")).toBe(true))
    })
})

describe("Conferência do produto novo (Adicionar produto)", () => {
    beforeEach(resetFakeApi)
    afterEach(cleanup)

    it("só o código lido: o item sem nome fica destacado com 'Informe o nome' e o salvar só libera com o nome", async () => {
        renderPanel([reviewItem({ nome: "", codigoBarras: "7891000100103", embalagem: "unidade", conteudoValor: null, conteudoUnidade: null, fotos: ["e1"] })], [])
        expect(screen.getByRole("button", { name: "Editar Item sem nome" }).getAttribute("data-invalid")).toBe("true")
        expect(screen.getAllByText(/Informe o nome/).length).toBeGreaterThan(0)
        const save = screen.getByRole<HTMLButtonElement>("button", { name: "Salvar na despensa" })
        expect(save.disabled).toBe(true)
        const panel = await openEditor("Item sem nome")
        expect(within(panel).getByLabelText<HTMLInputElement>("Código de barras").value).toBe("7891000100103")
        fireEvent.change(within(panel).getByLabelText("Nome"), { target: { value: "Café Pilão" } })
        fireEvent.change(within(panel).getByLabelText("Validade"), { target: { value: "2027-03-31" } })
        fireEvent.click(within(panel).getByRole("button", { name: "Concluir" }))
        await waitFor(() => expect(save.disabled).toBe(false))
        fireEvent.click(save)
        await waitFor(() => expect(savedBody()).toMatchObject({ itens: [{ nome: "Café Pilão", codigoBarras: "7891000100103", validade: "2027-03-31" }] }))
        expect(savedBody()).not.toHaveProperty("escaneado")
    })
})
