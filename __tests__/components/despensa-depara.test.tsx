/**
 * @vitest-environment happy-dom
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { QueryClient } from "@tanstack/react-query"
import { framerMotionMock } from "../helpers/framer-motion"
import { fakeApi, fakeApiState, pantryItem, resetFakeApi, reviewItem, submissionDto, withQuery } from "../helpers/despensa-api"
import type { DeparaLineDto, PantrySubmissionDto } from "@/features/despensa/types"

vi.mock("framer-motion", () => framerMotionMock())
vi.mock("@/components/motion/useShake", () => ({ useShake: () => [{ current: null }, vi.fn()], usePulse: () => [{ current: null }, () => undefined] }))
vi.mock("@/lib/api", async (original) => ({ ...(await original<typeof import("@/lib/api")>()), api: fakeApi }))
vi.mock("@/lib/pusher/client", () => ({ isPusherClientAvailable: () => false, acquireChannel: vi.fn(), releaseChannel: vi.fn() }))
vi.mock("@/features/despensa/barcode/photo-codes", () => ({ detectPhotoCodes: async () => [] }))
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), warning: vi.fn() }))
vi.mock("sonner", () => ({ toast, Toaster: () => null }))

const { MinhaDespensaScreen } = await import("@/features/despensa/components/MinhaDespensaScreen")
const { pantryKeys } = await import("@/features/despensa/hooks/usePantry")

/**
 * Depara da nota na tela: abre com o produto mais parecido já escolhido, o seletor mostra a capa e o nome e filtra por
 * nome e código, Concluir só libera com tudo decidido, Ignorar, produto novo com foto lida pela IA e código já
 * cadastrado virando vínculo; as escolhas sobrevivem a recarregar.
 */

const linha = (chave: string, descricao: string, item: Parameters<typeof reviewItem>[0] = {}): DeparaLineDto => ({ chave, descricao, codigo: null, quantidadeNota: item.quantidade ?? 1, unidadeNota: "UN", valor: 9.98, item: reviewItem({ chave, ...item }) })
const LEITE = pantryItem({ id: "leite", nome: "Leite integral", embalagem: "caixa", conteudoValor: 1, conteudoUnidade: "l", fotos: ["capa-leite"] })
const CAFE = pantryItem({ id: "cafe", nome: "Café Pilão", codigoBarras: "7896024900012", fotos: [] })
const deparaSubmission = (overrides: Partial<PantrySubmissionDto> = {}) =>
    submissionDto({ status: "conferencia", modo: "nota", fotos: [{ id: "n1", tipo: "nota", nome: "nota.jpg", mediaType: "image/jpeg", codigos: [], itemNota: null }], linhasNota: [linha("l1", "LEITE INT PIRACANJUBA 1L", { nome: "Leite integral", quantidade: 2, embalagem: "caixa" }), linha("l2", "SAB LIQ YPE 500ML", { nome: "Sabonete líquido" })], ...overrides })

let client: QueryClient
const renderScreen = () => render(withQuery(<MinhaDespensaScreen userId="u1" />, client))
const card = (descricao: string) => screen.getByRole("article", { name: descricao })
const concluir = () => screen.getByRole<HTMLButtonElement>("button", { name: "Concluir" })
const refreshSubmission = () => act(async () => void (await client.invalidateQueries({ queryKey: pantryKeys.submission })))

describe("Depara da nota", () => {
    beforeEach(() => {
        resetFakeApi()
        vi.clearAllMocks()
        window.localStorage.clear()
        client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
        fakeApiState.items = [LEITE, CAFE]
        fakeApiState.submission = deparaSubmission()
    })
    afterEach(cleanup)

    it("abre já preenchido: o produto mais parecido escolhido e o item sem produto em destaque; Concluir bloqueado", async () => {
        renderScreen()
        expect(await screen.findByTestId("depara-panel")).toBeTruthy()
        expect(within(card("LEITE INT PIRACANJUBA 1L")).getByRole("button", { name: "Produto de LEITE INT PIRACANJUBA 1L: Leite integral" })).toBeTruthy()
        expect(within(card("LEITE INT PIRACANJUBA 1L")).getByText("2 UN · R$ 9,98")).toBeTruthy()
        expect(card("SAB LIQ YPE 500ML").getAttribute("data-decided")).toBeNull()
        expect(screen.getByTestId("review-summary").textContent).toBe("2 itens · 1 sem produto")
        expect(concluir().disabled).toBe(true)
        expect(screen.getByText("Escolha o produto, crie um novo ou ignore cada item da nota antes de concluir.")).toBeTruthy()
    })

    it("o seletor mostra a capa e o nome de cada produto e filtra por nome e pelo código", async () => {
        renderScreen()
        await screen.findByTestId("depara-panel")
        fireEvent.click(within(card("SAB LIQ YPE 500ML")).getByRole("button", { name: "Produto de SAB LIQ YPE 500ML" }))
        const search = await screen.findByLabelText("Buscar Produto de SAB LIQ YPE 500ML")
        const options = screen.getAllByRole("option")
        expect(options.map((option) => option.textContent)).toEqual([expect.stringContaining("Leite integral"), expect.stringContaining("Café Pilão")])
        expect(options[0]!.querySelector("img")?.getAttribute("src")).toContain("/api/despensa/itens/leite/fotos/capa-leite")
        expect(within(options[1]!).getByText("7896024900012")).toBeTruthy()
        fireEvent.change(search, { target: { value: "cafe" } })
        expect(screen.getAllByRole("option").map((option) => option.textContent)).toEqual([expect.stringContaining("Café Pilão")])
        fireEvent.change(search, { target: { value: "490001" } })
        expect(screen.getAllByRole("option")).toHaveLength(1)
        fireEvent.click(screen.getByRole("option"))
        await waitFor(() => expect(within(card("SAB LIQ YPE 500ML")).getByRole("button", { name: "Produto de SAB LIQ YPE 500ML: Café Pilão" })).toBeTruthy())
        expect(concluir().disabled).toBe(false)
    })

    it("Ignorar item libera o Concluir, que grava as decisões; Desfazer volta ao estado anterior", async () => {
        renderScreen()
        await screen.findByTestId("depara-panel")
        fireEvent.click(within(card("SAB LIQ YPE 500ML")).getByRole("button", { name: "Ignorar item" }))
        expect(within(card("SAB LIQ YPE 500ML")).getByText("Item ignorado: nada será gravado.")).toBeTruthy()
        expect(screen.getByTestId("review-summary").textContent).toBe("2 itens")
        fireEvent.click(within(card("SAB LIQ YPE 500ML")).getByRole("button", { name: "Desfazer" }))
        expect(concluir().disabled).toBe(true)
        fireEvent.click(within(card("SAB LIQ YPE 500ML")).getByRole("button", { name: "Ignorar item" }))
        fireEvent.click(within(card("LEITE INT PIRACANJUBA 1L")).getByRole("button", { name: "Aumentar (caixas)" }))
        fireEvent.click(concluir())
        await waitFor(() => expect(fakeApiState.calls.find((call) => call.url === "/despensa/envio/depara/concluir")).toBeTruthy())
        expect(fakeApiState.calls.find((call) => call.url === "/despensa/envio/depara/concluir")!.body).toEqual({
            id: "s1",
            revisao: 3,
            linhas: [
                { chave: "l1", destino: { tipo: "existente", id: "leite", quantidade: 3 } },
                { chave: "l2", destino: { tipo: "ignorar" } },
            ],
        })
        await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Nota concluída: 1 somado(s)"))
    })

    it("as escolhas sobrevivem a recarregar a página", async () => {
        renderScreen()
        await screen.findByTestId("depara-panel")
        fireEvent.click(within(card("SAB LIQ YPE 500ML")).getByRole("button", { name: "Ignorar item" }))
        cleanup()
        client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
        renderScreen()
        await screen.findByTestId("depara-panel")
        expect(within(card("SAB LIQ YPE 500ML")).getByText("Item ignorado: nada será gravado.")).toBeTruthy()
        expect(concluir().disabled).toBe(false)
    })

    it("criar produto novo: foto obrigatória, Ler com IA, lendo → pronto com o nome do rótulo e o nome da nota; concluir cria", async () => {
        renderScreen()
        await screen.findByTestId("depara-panel")
        fireEvent.click(within(card("SAB LIQ YPE 500ML")).getByRole("button", { name: "Criar produto novo" }))
        const novo = within(card("SAB LIQ YPE 500ML")).getByTestId("depara-new-product")
        expect(within(novo).getByRole<HTMLButtonElement>("button", { name: /Ler com IA/ }).disabled).toBe(true)
        expect(within(novo).getByText("Tire ou escolha a foto do produto novo antes de concluir.")).toBeTruthy()

        const foto = { id: "p1", tipo: "embalagem" as const, nome: "ype.jpg", mediaType: "image/jpeg", codigos: [], itemNota: "l2" }
        const comFoto = deparaSubmission({ revisao: 4, fotos: [...deparaSubmission().fotos, foto] })
        fakeApiState.submission = comFoto
        fireEvent.change(within(novo).getByTestId("photo-picker-gallery"), { target: { files: [new File([new Uint8Array(4)], "ype.jpg", { type: "image/jpeg" })] } })
        await waitFor(() => expect(within(novo).getByRole<HTMLButtonElement>("button", { name: /Ler com IA/ }).disabled).toBe(false))
        const upload = fakeApiState.calls.find((call) => call.url === "/despensa/envio/fotos")!.body as FormData
        expect([upload.get("tipo"), upload.get("envioId"), upload.get("itemNota")]).toEqual(["embalagem", "s1", "l2"])

        fakeApiState.deparaReadResponse = { ...comFoto, revisao: 5, deparaLeituras: [{ chave: "l2", status: "processando", item: null, existenteId: null, fotos: [], id: "r-nova" }] }
        fireEvent.click(within(novo).getByRole("button", { name: /Ler com IA/ }))
        expect(await within(novo).findByText("Lendo o produto…")).toBeTruthy()
        expect(fakeApiState.calls.find((call) => call.url === "/despensa/envio/depara/ler")!.body).toEqual({ id: "s1", revisao: 4, chave: "l2" })

        fakeApiState.submission = { ...comFoto, revisao: 6, deparaLeituras: [{ chave: "l2", status: "pronto", existenteId: null, fotos: ["p1"], id: "r-nova", item: reviewItem({ chave: "l2", nome: "Sabonete Líquido Ypê 500 ml", embalagem: "frasco", conteudoValor: 500, conteudoUnidade: "ml", fotos: ["p1"] }) }] }
        await refreshSubmission()
        const edit = await within(novo).findByRole("button", { name: /Conferir produto/ })
        expect(within(novo).getByText("Sabonete Líquido Ypê 500 ml")).toBeTruthy()
        fireEvent.click(edit)
        const sheet = await screen.findByRole("dialog")
        expect(within(sheet).getByLabelText<HTMLInputElement>("Nome na nota").value).toBe("SAB LIQ YPE 500ML")
        expect(within(sheet).getByLabelText<HTMLInputElement>("Nome na nota").readOnly).toBe(true)
        fireEvent.click(within(sheet).getByRole("button", { name: "Concluir" }))
        await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())

        expect(concluir().disabled).toBe(false)
        fireEvent.click(concluir())
        await waitFor(() => expect(fakeApiState.calls.find((call) => call.url === "/despensa/envio/depara/concluir")).toBeTruthy())
        const body = fakeApiState.calls.find((call) => call.url === "/despensa/envio/depara/concluir")!.body as { linhas: { chave: string; destino: { tipo: string; item?: { nome: string } } }[] }
        expect(body.linhas[1]).toMatchObject({ chave: "l2", destino: { tipo: "novo", leituraId: "r-nova", item: { nome: "Sabonete Líquido Ypê 500 ml", embalagem: "frasco" } } })
    })

    it("o código lido de um produto já cadastrado vira vínculo, com o aviso", async () => {
        const foto = { id: "p1", tipo: "embalagem" as const, nome: "cafe.jpg", mediaType: "image/jpeg", codigos: ["7896024900012"], itemNota: "l2" }
        const comFoto = deparaSubmission({ fotos: [...deparaSubmission().fotos, foto] })
        fakeApiState.submission = comFoto
        renderScreen()
        await screen.findByTestId("depara-panel")
        fireEvent.click(within(card("SAB LIQ YPE 500ML")).getByRole("button", { name: "Criar produto novo" }))
        fakeApiState.deparaReadResponse = { ...comFoto, revisao: 4, deparaLeituras: [{ chave: "l2", status: "processando", item: null, existenteId: null, fotos: [], id: "r-nova" }] }
        fireEvent.click(within(card("SAB LIQ YPE 500ML")).getByRole("button", { name: /Ler com IA/ }))
        await within(card("SAB LIQ YPE 500ML")).findByText("Lendo o produto…")
        fakeApiState.submission = { ...comFoto, revisao: 5, deparaLeituras: [{ chave: "l2", status: "pronto", existenteId: "cafe", fotos: ["p1"], id: "r-nova", item: reviewItem({ chave: "l2", nome: "Café" }) }] }
        await refreshSubmission()
        expect(await within(card("SAB LIQ YPE 500ML")).findByText("Já está na despensa: vinculado a Café Pilão")).toBeTruthy()
        expect(within(card("SAB LIQ YPE 500ML")).getByRole("button", { name: "Produto de SAB LIQ YPE 500ML: Café Pilão" })).toBeTruthy()
        expect(concluir().disabled).toBe(false)
        // O vínculo veio da leitura: o servidor aplica o rótulo e guarda as fotos lidas.
        fireEvent.click(within(card("LEITE INT PIRACANJUBA 1L")).getByRole("button", { name: "Ignorar item" }))
        fireEvent.click(concluir())
        await waitFor(() => expect(fakeApiState.calls.find((call) => call.url === "/despensa/envio/depara/concluir")).toBeTruthy())
        const body = fakeApiState.calls.find((call) => call.url === "/despensa/envio/depara/concluir")!.body as { linhas: { chave: string; destino: unknown }[] }
        expect(body.linhas[1]).toEqual({ chave: "l2", destino: { tipo: "existente", id: "cafe", quantidade: 1, leituraId: "r-nova" } })
    })

    it("fotos trocadas depois da leitura: o resultado deixa de valer, volta o Ler com IA e Concluir bloqueia", async () => {
        const foto = { id: "p1", tipo: "embalagem" as const, nome: "cafe.jpg", mediaType: "image/jpeg", codigos: [], itemNota: "l2" }
        const lido = deparaSubmission({ fotos: [...deparaSubmission().fotos, foto], deparaLeituras: [{ chave: "l2", status: "pronto", existenteId: null, fotos: ["p1"], id: "r-cafe", item: reviewItem({ chave: "l2", nome: "Café Pilão", fotos: ["p1"] }) }] })
        window.localStorage.setItem("fomia:despensa:depara:s1", JSON.stringify({ l2: { tipo: "novo", aguardando: false, draft: reviewItem({ chave: "l2", nome: "Café Pilão" }), leituraId: "r-cafe" } }))
        fakeApiState.submission = lido
        renderScreen()
        await screen.findByTestId("depara-panel")
        expect(within(card("SAB LIQ YPE 500ML")).getByText("Café Pilão")).toBeTruthy()
        // Trocou a foto: o servidor tira a leitura do item (as fotos mudaram).
        fakeApiState.submission = { ...lido, revisao: 4, fotos: [...deparaSubmission().fotos, { ...foto, id: "p2" }], deparaLeituras: [] }
        await refreshSubmission()
        const novo = within(card("SAB LIQ YPE 500ML")).getByTestId("depara-new-product")
        expect(await within(novo).findByRole("button", { name: /Ler com IA/ })).toBeTruthy()
        expect(within(novo).queryByText("Café Pilão")).toBeNull()
        expect(within(card("SAB LIQ YPE 500ML")).getByText("A leitura deste produto mudou (fotos trocadas ou lida de novo). Leia com IA de novo antes de concluir.")).toBeTruthy()
        expect(concluir().disabled).toBe(true)
    })

    it("leitura refeita em outra aba (mesmas fotos), vista direto no estado final: o rascunho antigo deixa de valer", async () => {
        const foto = { id: "p1", tipo: "embalagem" as const, nome: "cafe.jpg", mediaType: "image/jpeg", codigos: [], itemNota: "l2" }
        const antigo = deparaSubmission({ fotos: [...deparaSubmission().fotos, foto], deparaLeituras: [{ chave: "l2", status: "pronto", existenteId: null, fotos: ["p1"], id: "r-cafe", item: reviewItem({ chave: "l2", nome: "Café Pilão", fotos: ["p1"] }) }] })
        window.localStorage.setItem("fomia:despensa:depara:s1", JSON.stringify({ l2: { tipo: "novo", aguardando: false, draft: reviewItem({ chave: "l2", nome: "Café Pilão" }), leituraId: "r-cafe" } }))
        fakeApiState.submission = antigo
        renderScreen()
        await screen.findByTestId("depara-panel")
        expect(within(card("SAB LIQ YPE 500ML")).getByText("Café Pilão")).toBeTruthy()
        // A outra aba trocou a foto e já leu o produto certo: as fotos "atuais" batem com a leitura nova, mas o id não.
        fakeApiState.submission = { ...antigo, revisao: 9, fotos: [...deparaSubmission().fotos, { ...foto, id: "p1" }], deparaLeituras: [{ chave: "l2", status: "pronto", existenteId: null, fotos: ["p1"], id: "r-cha", item: reviewItem({ chave: "l2", nome: "Chá Matte", fotos: ["p1"] }) }] }
        await refreshSubmission()
        const novo = within(card("SAB LIQ YPE 500ML")).getByTestId("depara-new-product")
        expect(await within(novo).findByRole("button", { name: /Ler com IA/ })).toBeTruthy()
        expect(within(novo).queryByText("Café Pilão")).toBeNull()
        expect(concluir().disabled).toBe(true)
    })

    it("produto novo com 8 fotos: adicionar bloqueia, remover continua; lote acima do teto avisa quantas ficaram de fora", async () => {
        const cheio = Array.from({ length: 8 }, (_, index) => ({ id: `p${index}`, tipo: "embalagem" as const, nome: `p${index}.jpg`, mediaType: "image/jpeg", codigos: [], itemNota: "l2" }))
        fakeApiState.submission = deparaSubmission({ fotos: [...deparaSubmission().fotos, ...cheio] })
        renderScreen()
        await screen.findByTestId("depara-panel")
        fireEvent.click(within(card("SAB LIQ YPE 500ML")).getByRole("button", { name: "Criar produto novo" }))
        const novo = within(card("SAB LIQ YPE 500ML")).getByTestId("depara-new-product")
        expect(within(novo).getByRole<HTMLButtonElement>("button", { name: /Galeria/ }).disabled).toBe(true)
        const remover = within(novo).getAllByRole<HTMLButtonElement>("button", { name: /^Remover/ })
        expect(remover).toHaveLength(8)
        expect(remover.every((button) => !button.disabled)).toBe(true)
        fireEvent.click(remover[0]!)
        await waitFor(() => expect(fakeApiState.calls.some((call) => call.method === "delete" && call.url === "/despensa/envio/fotos/p0")).toBe(true))
    })

    it("lote de 10 fotos num produto novo vazio: sobem 8 e o aviso diz que 2 não entraram", async () => {
        renderScreen()
        await screen.findByTestId("depara-panel")
        fireEvent.click(within(card("SAB LIQ YPE 500ML")).getByRole("button", { name: "Criar produto novo" }))
        const novo = within(card("SAB LIQ YPE 500ML")).getByTestId("depara-new-product")
        const files = Array.from({ length: 10 }, (_, index) => new File([new Uint8Array(4)], `f${index}.jpg`, { type: "image/jpeg" }))
        fireEvent.change(within(novo).getByTestId("photo-picker-gallery"), { target: { files } })
        expect(toast.warning).toHaveBeenCalledWith("2 fotos não entraram: o limite é de 8 fotos por produto.")
        await waitFor(() => expect(fakeApiState.calls.filter((call) => call.url === "/despensa/envio/fotos")).toHaveLength(8))
    })
})
