/**
 * @vitest-environment happy-dom
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { framerMotionMock } from "../helpers/framer-motion"
import { fakeApi, fakeApiState, pantryItem, resetFakeApi, reviewItem, submissionDto, withQuery } from "../helpers/despensa-api"

vi.mock("framer-motion", () => framerMotionMock())
vi.mock("@/lib/api", async (original) => ({ ...(await original<typeof import("@/lib/api")>()), api: fakeApi }))

const { ReviewPanel } = await import("@/features/despensa/components/ReviewPanel")

const renderPanel = (propostas = [reviewItem()], existing = [pantryItem({ nome: "Arroz", quantidade: 5, unidade: "kg" })]) =>
    render(withQuery(<ReviewPanel submission={submissionDto({ status: "conferencia", propostas })} existing={existing} categories={["Grãos"]} />))

describe("Conferência", () => {
    beforeEach(resetFakeApi)
    afterEach(cleanup)

    it("avisa a soma com o item existente e o item que não está na nota", () => {
        renderPanel([reviewItem(), reviewItem({ nome: "Sabão", quantidade: 1, unidade: "unidade", foraDaNota: true })])
        expect(screen.getByText("Será somado a Arroz (5 kg)")).toBeTruthy()
        expect(screen.getByText("Não está na nota")).toBeTruthy()
    })

    it("itens repetidos no envio avisam a soma entre si", () => {
        renderPanel([reviewItem({ nome: "Leite", quantidade: 1, unidade: "l" }), reviewItem({ nome: "leite", quantidade: 500, unidade: "ml" })], [])
        expect(screen.getByText("Será somado a Leite (1 L)")).toBeTruthy()
    })

    it("item incompleto fica destacado e impede salvar", () => {
        renderPanel()
        const card = screen.getByRole("region", { name: "Arroz" })
        fireEvent.change(within(card).getByLabelText("Nome"), { target: { value: "" } })
        const save = screen.getByRole("button", { name: "Salvar na despensa" }) as HTMLButtonElement
        expect(save.disabled).toBe(true)
        expect(screen.getByText("Complete os itens destacados para salvar.")).toBeTruthy()
        expect(screen.getByRole("region", { name: "Item sem nome" }).getAttribute("data-invalid")).toBe("true")
    })

    it("quantidade zero também impede salvar", () => {
        renderPanel()
        fireEvent.change(screen.getByLabelText("Quantidade"), { target: { value: "0" } })
        expect((screen.getByRole("button", { name: "Salvar na despensa" }) as HTMLButtonElement).disabled).toBe(true)
    })

    it("remove um item da conferência e salva o resto (decimais com vírgula)", async () => {
        renderPanel([reviewItem(), reviewItem({ nome: "Feijão", quantidade: 1, unidade: "kg" })])
        fireEvent.click(screen.getByRole("button", { name: "Remover Arroz da conferência" }))
        expect(screen.queryByRole("region", { name: "Arroz" })).toBeNull()
        fireEvent.change(screen.getByLabelText("Quantidade"), { target: { value: "1,5" } })
        fireEvent.click(screen.getByRole("button", { name: "Salvar na despensa" }))
        await waitFor(() => expect(fakeApiState.calls.some((call) => call.url === "/despensa/envio/salvar")).toBe(true))
        const body = fakeApiState.calls.find((call) => call.url === "/despensa/envio/salvar")!.body as { itens: { nome: string; quantidade: number }[] }
        expect(body.itens.map((item) => [item.nome, item.quantidade])).toEqual([["Feijão", 1.5]])
    })
})
