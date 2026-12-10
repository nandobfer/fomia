/**
 * @vitest-environment happy-dom
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { framerMotionMock } from "../helpers/framer-motion"
import { fakeApi, fakeApiState, resetFakeApi, submissionDto, withQuery } from "../helpers/despensa-api"
import type { PantrySubmissionDto } from "@/features/despensa/types"

vi.mock("framer-motion", () => framerMotionMock())
vi.mock("@/lib/api", async (original) => ({ ...(await original<typeof import("@/lib/api")>()), api: fakeApi }))

const { SubmissionComposer, draftHasContent } = await import("@/features/despensa/components/SubmissionComposer")
const { draftSummary } = await import("@/features/despensa/components/ComposerCompact")

const FOTO = { id: "f1", tipo: "embalagem" as const, nome: "frente.jpg", mediaType: "image/jpeg", papel: null }
const jpg = (name: string) => new File([new Uint8Array(4)], name, { type: "image/jpeg" })
const renderComposer = (submission: PantrySubmissionDto | null) => render(withQuery(<SubmissionComposer submission={submission} available />))
const field = () => screen.getByLabelText("O que você comprou?") as HTMLTextAreaElement
const readButton = () => screen.queryByRole("button", { name: /Ler com IA/ })

describe("Envio compacto", () => {
    beforeEach(resetFakeApi)
    afterEach(cleanup)

    it("sem rascunho começa fechado: campo de uma linha e os atalhos Nota fiscal e Embalagem", () => {
        renderComposer(null)
        expect(field().getAttribute("rows")).toBe("1")
        expect(readButton()).toBeNull()
        expect(screen.getByRole("button", { name: "Nota fiscal" }).className).toContain("h-11")
        expect(screen.getByRole("button", { name: "Embalagem" }).className).toContain("h-11")
        expect(screen.queryByText(/^Rascunho:/)).toBeNull()
    })

    it("o atalho Escaneador leva à página do escaneador, com 44 px, mesmo sem o agente", () => {
        render(withQuery(<SubmissionComposer submission={null} available={false} />))
        const link = screen.getByRole("link", { name: "Escaneador" })
        expect(link.getAttribute("href")).toBe("/minha-despensa/escaneador")
        expect(link.className).toContain("h-11")
        expect(link.className).toContain("basis-full")
    })

    it("produto escaneado aguardando: avisa e leva ao escaneador", () => {
        renderComposer(submissionDto({ escaneado: { codigo: "7891000100103" }, fotos: [{ ...FOTO, papel: "embalagem" }] }))
        expect(screen.getByText(/Produto escaneado \(7891000100103\) aguardando fotos/)).toBeTruthy()
        expect(screen.getByRole("link", { name: "continue no Escaneador" }).getAttribute("href")).toBe("/minha-despensa/escaneador")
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
        expect(screen.getByText("Fonte de verdade para o nome e a quantidade de cada item.")).toBeTruthy()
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

    it("Fechar recolhe sem apagar e o compacto mostra o resumo do rascunho", () => {
        renderComposer(submissionDto({ texto: "comprei arroz", fotos: [FOTO] }))
        fireEvent.click(screen.getByRole("button", { name: "Fechar" }))
        expect(readButton()).toBeNull()
        expect(field().value).toBe("comprei arroz")
        expect(screen.getByText("Rascunho: 1 foto · texto")).toBeTruthy()
        expect(draftSummary({ photos: 2, hasText: false, uploading: 1 })).toBe("Rascunho: 2 fotos · 1 foto enviando")
        expect(draftSummary({ photos: 0, hasText: false, uploading: 0 })).toBeNull()
    })

    it("o atalho abre o menu com Galeria e Câmera", async () => {
        renderComposer(null)
        const trigger = screen.getByRole("button", { name: "Nota fiscal" })
        fireEvent.pointerDown(trigger, { button: 0, ctrlKey: false, pointerType: "mouse" })
        expect(await screen.findByRole("menuitem", { name: "Galeria" })).toBeTruthy()
        expect(screen.getByRole("menuitem", { name: "Câmera" })).toBeTruthy()
        const inputs = screen.getAllByTestId("photo-picker-gallery") as HTMLInputElement[]
        const click = vi.spyOn(inputs[0]!, "click")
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
        fireEvent.change(screen.getAllByTestId("photo-picker-gallery")[0]!, { target: { files: [jpg("nota.jpg")] } })
        expect(readButton()).toBeTruthy()
        expect(await screen.findByRole("status", { name: "Enviando 45%" })).toBeTruthy()
        const upload = fakeApiState.calls.find((call) => call.url === "/despensa/envio/fotos")!
        expect((upload.body as FormData).get("tipo")).toBe("nota")
        expect((upload.body as FormData).get("envioId")).toBe("s1")
        await act(async () => release())
        await waitFor(() => expect(screen.queryByRole("status", { name: /Enviando/ })).toBeNull())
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
