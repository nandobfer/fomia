/**
 * @vitest-environment happy-dom
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { QueryClient } from "@tanstack/react-query"
import { framerMotionMock } from "../helpers/framer-motion"
import { fakeApi, fakeApiState, pantryItem, resetFakeApi, submissionDto, withQuery } from "../helpers/despensa-api"

vi.mock("framer-motion", () => framerMotionMock())
vi.mock("@/lib/api", async (original) => ({ ...(await original<typeof import("@/lib/api")>()), api: fakeApi }))
vi.mock("@/lib/pusher/client", () => ({ isPusherClientAvailable: () => false, acquireChannel: vi.fn(), releaseChannel: vi.fn() }))

const { MinhaDespensaScreen } = await import("@/features/despensa/components/MinhaDespensaScreen")
const { pantryKeys } = await import("@/features/despensa/hooks/usePantry")

const renderScreen = () => render(withQuery(<MinhaDespensaScreen userId="u1" />))
/** O envio mora no modal aberto pelo FAB (FOM-12). */
const openComposer = async () => {
    fireEvent.click(await screen.findByRole("button", { name: /^Adicionar à despensa/ }))
    return screen.findByRole("dialog")
}

describe("Minha despensa", () => {
    beforeEach(resetFakeApi)
    afterEach(cleanup)

    it("sem o agente configurado, o envio fica desabilitado com a mensagem", async () => {
        fakeApiState.available = false
        renderScreen()
        await openComposer()
        expect(await screen.findByText("O cadastro por IA ainda não foi configurado. Fale com o administrador.")).toBeTruthy()
        // Sem rascunho, o envio fica compacto: campo e atalhos de foto desabilitados.
        expect((screen.getByLabelText("O que você comprou?") as HTMLTextAreaElement).disabled).toBe(true)
        expect((screen.getByRole("button", { name: "Enviar nota" }) as HTMLButtonElement).disabled).toBe(true)
        expect((screen.getByRole("button", { name: "Adicionar produto" }) as HTMLButtonElement).disabled).toBe(true)
        expect(screen.queryByRole("button", { name: /Ler com IA/ })).toBeNull()
    })

    it("falha de leitura: mensagem e Tentar novamente, sem perder o texto", async () => {
        fakeApiState.submission = submissionDto({ status: "erro", texto: "comprei arroz", erro: "Não foi possível ler o envio." })
        renderScreen()
        await openComposer()
        expect(await screen.findByText("Não foi possível ler o envio.")).toBeTruthy()
        expect((screen.getByLabelText("O que você comprou?") as HTMLTextAreaElement).value).toBe("comprei arroz")
        await waitFor(() => expect((screen.getByRole("button", { name: /Tentar novamente/ }) as HTMLButtonElement).disabled).toBe(false))
        fireEvent.click(screen.getByRole("button", { name: /Tentar novamente/ }))
        await waitFor(() => expect(fakeApiState.calls.find((call) => call.url === "/despensa/envio/ler")?.body).toEqual({ texto: "comprei arroz", id: "s1", revisao: 3 }))
    })

    it("nenhum item identificado mantém o envio para ajuste", async () => {
        fakeApiState.submission = submissionDto({ semItens: true, texto: "um gato" })
        renderScreen()
        await openComposer()
        expect(await screen.findByText("Nenhum item identificado. Tente outra foto ou descreva o item.")).toBeTruthy()
        expect((screen.getByLabelText("O que você comprou?") as HTMLTextAreaElement).value).toBe("um gato")
    })

    it("lendo: estado de carregamento", async () => {
        fakeApiState.submission = submissionDto({ status: "processando", texto: "x" })
        renderScreen()
        await openComposer()
        expect(await screen.findByText(/Lendo o envio/)).toBeTruthy()
    })

    it("conferência aberta substitui o envio", async () => {
        fakeApiState.submission = submissionDto({ status: "conferencia", propostas: [] })
        renderScreen()
        expect(await screen.findByText("Conferência")).toBeTruthy()
        // A conferência ocupa a tela: sem cabeçalho da página, sem envio e sem lista.
        expect(screen.queryByRole("button", { name: /Ler com IA/ })).toBeNull()
        expect(screen.queryByLabelText("O que você comprou?")).toBeNull()
        expect(screen.queryByText("Minha despensa")).toBeNull()
        expect(screen.queryByLabelText("Buscar na despensa")).toBeNull()
        expect(screen.queryByTestId("submission-fab")).toBeNull()
        expect(screen.getByText("Nenhum item na conferência. Cancele para fazer um novo envio.")).toBeTruthy()
        expect((screen.getByRole("button", { name: "Salvar na despensa" }) as HTMLButtonElement).disabled).toBe(true)
        // A conferência preenche a altura útil da área que rola (a barra vai à base mesmo sem itens).
        // A etapa é uma coluna com a altura útil; o contêiner cresce nela e o painel cresce no estado (troca animada).
        const step = screen.getByTestId("step-review")
        expect(step.className.split(/\s+/)).toEqual(expect.arrayContaining(["min-h-full", "flex", "flex-col"]))
        const container = screen.getByTestId("review-screen")
        expect(container.parentElement).toBe(step)
        expect(container.className.split(/\s+/)).toEqual(expect.arrayContaining(["min-h-full", "flex", "flex-col", "flex-1"]))
        const statePane = screen.getByTestId("review-panel").parentElement!
        expect(statePane.parentElement).toBe(container)
        expect(statePane.className.split(/\s+/)).toEqual(expect.arrayContaining(["flex", "flex-1", "flex-col"]))
    })

    it("não descarta com fotos subindo; depois descarta o envio mostrado", async () => {
        fakeApiState.submission = submissionDto({ texto: "x" })
        let release: () => void = () => undefined
        fakeApiState.uploadGate = new Promise<void>((resolve) => {
            release = resolve
        })
        renderScreen()
        await openComposer()
        await screen.findByRole("button", { name: "Descartar envio" })
        const gallery = screen.getAllByTestId("photo-picker-gallery")[1]!
        fireEvent.change(gallery, { target: { files: [new File([new Uint8Array(4)], "a.jpg", { type: "image/jpeg" }), new File([new Uint8Array(4)], "b.jpg", { type: "image/jpeg" })] } })
        // Uma requisição em andamento e outra na fila: descartar fica bloqueado, com o motivo visível.
        await waitFor(() => expect((screen.getByRole("button", { name: "Descartar envio" }) as HTMLButtonElement).disabled).toBe(true))
        expect(screen.getByText("Aguarde as fotos terminarem de subir para ler ou descartar o envio.")).toBeTruthy()
        const uploads = fakeApiState.calls.filter((call) => call.url === "/despensa/envio/fotos")
        expect(uploads).toHaveLength(1)
        expect((uploads[0]!.body as FormData).get("envioId")).toBe("s1")
        release()
        await waitFor(() => expect((screen.getByRole("button", { name: "Descartar envio" }) as HTMLButtonElement).disabled).toBe(false))
        expect(fakeApiState.calls.filter((call) => call.url === "/despensa/envio/fotos")).toHaveLength(2)
        fireEvent.click(screen.getByRole("button", { name: "Descartar envio" }))
        const dialog = await screen.findByRole("alertdialog")
        fireEvent.click(within(dialog).getByRole("button", { name: "Descartar" }))
        await waitFor(() => expect(fakeApiState.calls.some((call) => call.method === "delete" && call.url === "/despensa/envio?id=s1&revisao=3")).toBe(true))
    })

    it("atualização do envio que falha em segundo plano mantém o formulário e o texto digitado", async () => {
        fakeApiState.submission = submissionDto({ texto: "" })
        const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
        render(withQuery(<MinhaDespensaScreen userId="u1" />, qc))
        await openComposer()
        const texto = (await screen.findByLabelText("O que você comprou?")) as HTMLTextAreaElement
        fireEvent.change(texto, { target: { value: "comprei 2 kg de arroz" } })
        fakeApiState.failSubmission = true
        await qc.refetchQueries({ queryKey: pantryKeys.submission })
        expect(await screen.findByText("Não foi possível atualizar o envio. O que você digitou continua aqui.")).toBeTruthy()
        expect(screen.queryByText("Não foi possível carregar o envio")).toBeNull()
        expect((screen.getByLabelText("O que você comprou?") as HTMLTextAreaElement).value).toBe("comprei 2 kg de arroz")
        // Com a atualização em erro, a leitura não começa (o envio mostrado pode não ser mais o aberto).
        expect((screen.getByRole("button", { name: /Ler com IA/ }) as HTMLButtonElement).disabled).toBe(true)
        expect(screen.getByText("Atualize o envio para ler com IA.")).toBeTruthy()
        fakeApiState.failSubmission = false
        await qc.refetchQueries({ queryKey: pantryKeys.submission })
        await waitFor(() => expect((screen.getByRole("button", { name: /Ler com IA/ }) as HTMLButtonElement).disabled).toBe(false))
        fireEvent.click(screen.getByRole("button", { name: /Ler com IA/ }))
        await waitFor(() => expect(fakeApiState.calls.find((call) => call.url === "/despensa/envio/ler")?.body).toEqual({ texto: "comprei 2 kg de arroz", id: "s1", revisao: 3 }))
    })

    it("estado vazio convida ao primeiro envio", async () => {
        renderScreen()
        expect(await screen.findByText("Sua despensa está vazia")).toBeTruthy()
        expect(screen.getByText("Toque no botão + para fazer o primeiro envio: descreva os itens ou fotografe um produto ou a nota fiscal.")).toBeTruthy()
    })

    it("lista com Em falta, ajuste e remoção com confirmação", async () => {
        fakeApiState.items = [pantryItem({ id: "a", nome: "Arroz", quantidade: 0, embalagem: "pacote", conteudoValor: 5, conteudoUnidade: "kg", marca: "Tio", categorias: ["Grãos"] })]
        renderScreen()
        expect(await screen.findByText("Em falta")).toBeTruthy()
        expect(screen.getByText("0 pacotes de 5 kg · Tio")).toBeTruthy()
        fireEvent.click(screen.getByRole("button", { name: "Abrir Arroz" }))
        const panel = await screen.findByRole("dialog")
        fireEvent.click(within(panel).getByRole("button", { name: "Remover" }))
        const dialog = await screen.findByRole("alertdialog")
        expect(within(dialog).getByText("Remover Arroz da sua despensa?")).toBeTruthy()
        expect(within(dialog).getByRole("button", { name: "Cancelar" })).toBeTruthy()
        fireEvent.click(within(dialog).getByRole("button", { name: "Remover" }))
        await waitFor(() => expect(fakeApiState.calls.some((call) => call.method === "delete" && call.url === "/despensa/itens/a")).toBe(true))
    })
})
