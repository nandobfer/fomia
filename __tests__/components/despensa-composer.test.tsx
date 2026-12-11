/**
 * @vitest-environment happy-dom
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { useState } from "react"
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { framerMotionMock } from "../helpers/framer-motion"
import { fakeApi, fakeApiState, resetFakeApi, submissionDto, withQuery } from "../helpers/despensa-api"
import type { PantrySubmissionDto } from "@/features/despensa/types"

vi.mock("framer-motion", () => framerMotionMock())
vi.mock("@/lib/api", async (original) => ({ ...(await original<typeof import("@/lib/api")>()), api: fakeApi }))
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), warning: vi.fn() }))
vi.mock("sonner", () => ({ toast, Toaster: () => null }))
// Leitor de código de barras do aparelho: a foto "codigo.jpg" mostra o código do arroz.
const detectPhotoCodes = vi.fn(async (file: File) => (file.name === "codigo.jpg" ? ["7891000100103"] : []))
vi.mock("@/features/despensa/barcode/photo-codes", () => ({ detectPhotoCodes: (file: File) => detectPhotoCodes(file) }))

const { SubmissionComposer, draftHasContent } = await import("@/features/despensa/components/SubmissionComposer")
const { ComposerCompact, COMPOSER_PHOTO_ACTIONS_CLASS, draftSummary } = await import("@/features/despensa/components/ComposerCompact")

const FOTO = { id: "f1", tipo: "embalagem" as const, nome: "frente.jpg", mediaType: "image/jpeg", codigos: [], itemNota: null }
const jpg = (name: string) => new File([new Uint8Array(4)], name, { type: "image/jpeg" })
/** O envio com o modal aberto (o estado do modal mora no dock; aqui, um `useState`). */
function OpenComposer({ submission }: { submission: PantrySubmissionDto | null }) {
    const [open, setOpen] = useState(true)
    return <SubmissionComposer submission={submission} available open={open} onOpenChange={setOpen} />
}
const renderComposer = (submission: PantrySubmissionDto | null) => render(withQuery(<OpenComposer submission={submission} />))
const field = () => screen.getByLabelText("O que você comprou?") as HTMLTextAreaElement
const readButton = () => screen.queryByRole("button", { name: /Ler com IA/ })

describe("Envio compacto", () => {
    beforeEach(resetFakeApi)
    afterEach(cleanup)

    it("sem rascunho começa fechado: o campo de uma linha e só os botões Adicionar produto e Enviar nota, um por linha na largura toda com 44 px", () => {
        renderComposer(null)
        expect(field().getAttribute("rows")).toBe("1")
        expect(readButton()).toBeNull()
        const produto = screen.getByRole("button", { name: "Adicionar produto" })
        const nota = screen.getByRole("button", { name: "Enviar nota" })
        // Um embaixo do outro: o contêiner é uma coluna (FOM-12).
        expect(COMPOSER_PHOTO_ACTIONS_CLASS.split(/\s+/)).toEqual(expect.arrayContaining(["flex", "flex-col"]))
        expect(screen.getByTestId("composer-photo-actions").className).toBe(COMPOSER_PHOTO_ACTIONS_CLASS)
        for (const button of [produto, nota]) {
            expect(button.className).toContain("h-11")
            expect(button.className).toContain("w-full")
            expect(button.parentElement!.className.split(/\s+/)).toContain("w-full")
            expect(button.parentElement!.parentElement).toBe(screen.getByTestId("composer-photo-actions"))
        }
        for (const old of ["Nota fiscal", "Embalagem", "Escaneador"]) expect(screen.queryByRole("button", { name: old })).toBeNull()
        expect(screen.queryByRole("link", { name: "Escaneador" })).toBeNull()
        expect(screen.queryByText(/^Rascunho:/)).toBeNull()
    })

    it("cada botão abre Galeria e Câmera; a Câmera é a do aparelho (capture=environment), sem câmera própria", async () => {
        const getUserMedia = vi.fn()
        Object.defineProperty(navigator, "mediaDevices", { configurable: true, value: { getUserMedia } })
        renderComposer(null)
        for (const [index, name] of ["Adicionar produto", "Enviar nota"].entries()) {
            fireEvent.pointerDown(screen.getByRole("button", { name }), { button: 0, ctrlKey: false, pointerType: "mouse" })
            expect(await screen.findByRole("menuitem", { name: "Galeria" })).toBeTruthy()
            const camera = screen.getAllByTestId("photo-picker-camera")[index] as HTMLInputElement
            expect(camera.getAttribute("capture")).toBe("environment")
            const click = vi.spyOn(camera, "click")
            fireEvent.click(screen.getByRole("menuitem", { name: "Câmera" }))
            expect(click).toHaveBeenCalled()
            await waitFor(() => expect(screen.queryByRole("menuitem", { name: "Galeria" })).toBeNull())
        }
        expect(getUserMedia).not.toHaveBeenCalled()
        // Nenhuma câmera própria: o único diálogo é o modal do envio.
        expect(screen.getAllByRole("dialog").map((dialog) => dialog.getAttribute("aria-labelledby") && document.getElementById(dialog.getAttribute("aria-labelledby")!)?.textContent)).toEqual(["Adicionar à despensa"])
    })

    it("um envio é de um produto ou de uma nota: com foto de produto, Enviar nota fica desabilitado com o aviso", () => {
        render(<ComposerCompact summary={null} disabled={false} kind="embalagem" onAdd={vi.fn()} onReject={vi.fn()} />)
        const nota = screen.getByRole("button", { name: "Enviar nota" }) as HTMLButtonElement
        expect(nota.disabled).toBe(true)
        expect((screen.getByRole("button", { name: "Adicionar produto" }) as HTMLButtonElement).disabled).toBe(false)
        const hint = document.getElementById(nota.getAttribute("aria-describedby")!)!
        expect(hint.textContent).toBe("Um envio é de um produto ou de uma nota. Leia ou descarte este envio para trocar.")
    })

    it("rascunho vazio (de outra aba) também fica fechado", () => {
        renderComposer(submissionDto())
        expect(readButton()).toBeNull()
    })

    it("tocar no campo expande no lugar", () => {
        renderComposer(null)
        fireEvent.focus(field())
        expect(field().getAttribute("rows")).toBe("4")
        expect(readButton()).toBeTruthy()
        // Sem fotos, as duas seções: a do produto e a da nota.
        expect(screen.getByText(/Fonte de verdade para o nome e a quantidade de cada item/)).toBeTruthy()
        expect(screen.getByText(/de UM produto \(até 8 fotos\)/)).toBeTruthy()
        expect(readButton()!.className).toContain("w-full")
    })

    it("digitar expande", () => {
        renderComposer(null)
        fireEvent.change(field(), { target: { value: "arroz" } })
        expect(readButton()).toBeTruthy()
    })

    it("retoma expandido quando o rascunho tem texto ou fotos", () => {
        renderComposer(submissionDto({ texto: "comprei arroz" }))
        expect(readButton()).toBeTruthy()
        expect(field().value).toBe("comprei arroz")
        cleanup()
        renderComposer(submissionDto({ fotos: [FOTO] }))
        expect(readButton()).toBeTruthy()
        expect(draftHasContent(null)).toBe(false)
        expect(draftHasContent(submissionDto({ texto: "  " }))).toBe(false)
    })

    it("sem o botão Fechar interno (o X do modal fecha); as ações ficam no rodapé do painel; o compacto mostra o resumo do rascunho", () => {
        renderComposer(submissionDto({ texto: "comprei arroz", fotos: [FOTO] }))
        const dialog = screen.getByRole("dialog")
        expect(screen.getAllByRole("button", { name: "Fechar" })).toHaveLength(1)
        // O único "Fechar" é o X do cabeçalho do painel, fora do formulário.
        expect(screen.getByRole("region", { name: "Adicionar à despensa" }).contains(screen.getByRole("button", { name: "Fechar" }))).toBe(false)
        const body = screen.getByRole("region", { name: "Adicionar à despensa" }).parentElement!
        expect(body.className).toContain("overflow-y-auto")
        for (const name of [/Ler com IA/, "Descartar envio"]) {
            const button = screen.getByRole("button", { name })
            expect(dialog.contains(button)).toBe(true)
            expect(body.contains(button)).toBe(false)
        }
        cleanup()
        render(<ComposerCompact summary="Rascunho: 1 foto · texto" disabled={false} kind={null} onAdd={vi.fn()} onReject={vi.fn()} />)
        expect(screen.getByText("Rascunho: 1 foto · texto")).toBeTruthy()
        expect(draftSummary({ photos: 2, hasText: false, uploading: 1 })).toBe("Rascunho: 2 fotos · 1 foto enviando")
        expect(draftSummary({ photos: 0, hasText: false, uploading: 0 })).toBeNull()
    })

    it("com fotos de nota, o envio aberto mostra só a seção da nota", () => {
        renderComposer(submissionDto({ fotos: [{ ...FOTO, tipo: "nota" }] }))
        expect(screen.getByText(/Fonte de verdade para o nome e a quantidade de cada item/)).toBeTruthy()
        expect(screen.queryByText(/de UM produto/)).toBeNull()
    })

    it("o atalho abre o menu com Galeria e Câmera", async () => {
        renderComposer(null)
        const trigger = screen.getByRole("button", { name: "Enviar nota" })
        fireEvent.pointerDown(trigger, { button: 0, ctrlKey: false, pointerType: "mouse" })
        expect(await screen.findByRole("menuitem", { name: "Galeria" })).toBeTruthy()
        expect(screen.getByRole("menuitem", { name: "Câmera" })).toBeTruthy()
        const inputs = screen.getAllByTestId("photo-picker-gallery") as HTMLInputElement[]
        const click = vi.spyOn(inputs[1]!, "click")
        fireEvent.click(screen.getByRole("menuitem", { name: "Galeria" }))
        expect(click).toHaveBeenCalled()
    })

    it("foto escolhida no envio fechado já sobe (como nota fiscal), expande e mostra o percentual", async () => {
        let release: () => void = () => undefined
        const gate = new Promise<void>((resolve) => {
            release = resolve
        })
        const post = fakeApi.post as unknown as { mockImplementationOnce: (impl: (url: string, body: FormData, config?: { onUploadProgress?: (event: { loaded: number; total: number }) => void }) => Promise<unknown>) => void }
        post.mockImplementationOnce(async (url, body, config) => {
            fakeApiState.calls.push({ method: "post", url, body })
            config?.onUploadProgress?.({ loaded: 45, total: 100 })
            await gate
            return { data: { success: true, data: submissionDto({ fotos: [{ ...FOTO, tipo: "nota" }] }) } }
        })
        renderComposer(submissionDto())
        fireEvent.change(screen.getAllByTestId("photo-picker-gallery")[1]!, { target: { files: [jpg("nota.jpg")] } })
        expect(readButton()).toBeTruthy()
        expect(await screen.findByRole("status", { name: "Enviando 45%" })).toBeTruthy()
        const upload = fakeApiState.calls.find((call) => call.url === "/despensa/envio/fotos")!
        expect((upload.body as FormData).get("tipo")).toBe("nota")
        expect((upload.body as FormData).get("envioId")).toBe("s1")
        await act(async () => release())
        await waitFor(() => expect(screen.queryByRole("status", { name: /Enviando/ })).toBeNull())
        // Foto de nota não passa pelo leitor de código de barras.
        expect(detectPhotoCodes).not.toHaveBeenCalled()
    })

    it("lote de 10 fotos de produto: sobem 8 e o aviso diz quantas ficaram de fora; com 8, remover continua", async () => {
        renderComposer(submissionDto())
        const files = Array.from({ length: 10 }, (_, index) => jpg(`p${index}.jpg`))
        fireEvent.change(screen.getAllByTestId("photo-picker-gallery")[0]!, { target: { files } })
        expect(toast.warning).toHaveBeenCalledWith("2 fotos não entraram: o limite é de 8 fotos por produto.")
        await waitFor(() => expect(fakeApiState.calls.filter((call) => call.url === "/despensa/envio/fotos")).toHaveLength(8))
        cleanup()
        const cheio = Array.from({ length: 8 }, (_, index) => ({ ...FOTO, id: `f${index}`, nome: `f${index}.jpg` }))
        renderComposer(submissionDto({ fotos: cheio }))
        // Só a seção do produto aparece (envio de produto).
        expect(screen.getByRole<HTMLButtonElement>("button", { name: /^Galeria/ }).disabled).toBe(true)
        const remover = screen.getAllByRole<HTMLButtonElement>("button", { name: /^Remover/ })
        expect(remover).toHaveLength(8)
        expect(remover.every((button) => !button.disabled)).toBe(true)
    })

    it("foto de produto passa pelo leitor de código de barras do aparelho e os códigos sobem junto", async () => {
        renderComposer(submissionDto())
        fireEvent.change(screen.getAllByTestId("photo-picker-gallery")[0]!, { target: { files: [jpg("codigo.jpg"), jpg("frente.jpg")] } })
        await waitFor(() => expect(fakeApiState.calls.filter((call) => call.url === "/despensa/envio/fotos")).toHaveLength(2))
        const [first, second] = fakeApiState.calls.filter((call) => call.url === "/despensa/envio/fotos").map((call) => call.body as FormData)
        expect(first!.get("tipo")).toBe("embalagem")
        expect(JSON.parse(String(first!.get("codigos")))).toEqual(["7891000100103"])
        expect(second!.get("codigos")).toBeNull()
        expect(first!.get("itemNota")).toBeNull()
    })

    it("lendo: o envio vira a faixa de leitura", () => {
        renderComposer(submissionDto({ status: "processando", texto: "x" }))
        expect(screen.getByText(/Lendo o envio… isso pode levar alguns segundos\./)).toBeTruthy()
        expect(screen.queryByLabelText("O que você comprou?")).toBeNull()
    })

    it("erro: a faixa traz Tentar novamente e o texto e as fotos continuam", () => {
        renderComposer(submissionDto({ status: "erro", texto: "comprei arroz", fotos: [FOTO] }))
        expect(screen.getByText("Não foi possível ler o envio.")).toBeTruthy()
        expect(screen.getByRole("button", { name: /Tentar novamente/ })).toBeTruthy()
        expect(field().value).toBe("comprei arroz")
        expect(screen.getByAltText("frente.jpg")).toBeTruthy()
    })
})
