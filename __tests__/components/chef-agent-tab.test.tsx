/**
 * @vitest-environment happy-dom
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { withQuery } from "../helpers/despensa-api"

/**
 * Aba do Agente Chef: a lista de restrições inclui, renomeia, remove (com confirmação) e reordena, e o "Salvar" grava a
 * lista junto da configuração; sem `integrations.edit`, tudo fica só de leitura (sem "Salvar", com aviso).
 */

const permissions = { list: ["integrations.view", "integrations.edit"] }
const put = vi.fn<(url: string, body: unknown) => Promise<unknown>>(async (_url, body) => ({ data: { success: true, data: { settings: body, isDefault: false, disponivel: true, motivo: null } } }))
const SETTINGS = {
    enabled: true,
    provider: "gemini",
    model: "m",
    agent: null,
    variant: null,
    temperature: null,
    maxOutputTokens: null,
    fallbacks: [],
    instrucoes: "",
    restricoes: [
        { chave: "vegano", rotulo: "Vegano" },
        { chave: "sem-gluten", rotulo: "Sem glúten" },
    ],
}

vi.mock("@nandobfer/integracoes/ia/react", () => ({
    useAiProviderStatuses: () => ({ providers: [{ id: "gemini", integrationId: "ai_gemini", name: "Gemini", configured: true, connected: true }] }),
    useAiModels: () => ({ data: [], isLoading: false, isError: false, error: null }),
    AiProviderTabs: () => null,
    ModelPickerField: () => null,
    VariantSelectField: () => null,
    FallbackModelsField: () => null,
    TemperatureInput: () => null,
}))
vi.mock("@nandobfer/perfix/react", () => ({ usePermissions: () => ({ can: (key: string) => permissions.list.includes(key) }) }))
vi.mock("@/lib/api", async (original) => ({
    ...(await original<typeof import("@/lib/api")>()),
    api: { get: async () => ({ data: { success: true, data: { settings: SETTINGS, isDefault: false, disponivel: true, motivo: null } } }), put: (url: string, body: unknown) => put(url, body) },
}))

const { ChefAgentTab } = await import("@/features/receitas/components/ChefAgentTab")

const rows = () => within(screen.getByRole("list", { name: "Restrições e preferências" })).getAllByRole("listitem").map((row) => row.textContent?.trim())

describe("aba do Agente Chef", () => {
    beforeEach(() => {
        permissions.list = ["integrations.view", "integrations.edit"]
        put.mockClear()
    })
    afterEach(cleanup)

    it("inclui, renomeia, reordena e remove restrições, e salva a lista", async () => {
        render(withQuery(<ChefAgentTab onDirtyChange={() => undefined} />))
        await screen.findByRole("list", { name: "Restrições e preferências" })

        fireEvent.change(screen.getByLabelText("Nova restrição"), { target: { value: "sem glúten" } })
        fireEvent.click(screen.getByRole("button", { name: "Incluir" }))
        expect(await screen.findByText('"sem glúten" já está na lista.')).toBeTruthy()

        fireEvent.change(screen.getByLabelText("Nova restrição"), { target: { value: "Sem amendoim" } })
        fireEvent.click(screen.getByRole("button", { name: "Incluir" }))
        await waitFor(() => expect(rows()).toEqual(["Vegano", "Sem glúten", "Sem amendoim"]))

        fireEvent.click(screen.getByRole("button", { name: "Subir Sem amendoim" }))
        await waitFor(() => expect(rows()).toEqual(["Vegano", "Sem amendoim", "Sem glúten"]))

        fireEvent.click(screen.getByRole("button", { name: "Renomear Vegano" }))
        const rename = screen.getByLabelText("Novo nome de Vegano")
        fireEvent.change(rename, { target: { value: "Vegano estrito" } })
        fireEvent.keyDown(rename, { key: "Enter" })
        await waitFor(() => expect(rows()).toEqual(["Vegano estrito", "Sem amendoim", "Sem glúten"]))

        fireEvent.click(screen.getByRole("button", { name: "Remover Sem glúten" }))
        fireEvent.click(await screen.findByRole("button", { name: "Remover" }))
        await waitFor(() => expect(rows()).toEqual(["Vegano estrito", "Sem amendoim"]))

        fireEvent.click(screen.getByRole("button", { name: "Salvar" }))
        await waitFor(() => expect(put).toHaveBeenCalled())
        expect((put.mock.calls[0]![1] as { restricoes: unknown }).restricoes).toEqual([
            { chave: "vegano", rotulo: "Vegano estrito" },
            { chave: "sem-amendoim", rotulo: "Sem amendoim" },
        ])
    })

    it("sem permissão de edição: somente leitura, sem Salvar nem botões da lista", async () => {
        permissions.list = ["integrations.view"]
        render(withQuery(<ChefAgentTab onDirtyChange={() => undefined} />))
        expect(await screen.findByText("Somente leitura: você não tem permissão para editar.")).toBeTruthy()
        expect(rows()).toEqual(["Vegano", "Sem glúten"])
        expect(screen.queryByRole("button", { name: "Salvar" })).toBeNull()
        expect(screen.queryByLabelText("Nova restrição")).toBeNull()
        expect(screen.queryByRole("button", { name: /Remover/ })).toBeNull()
        expect((screen.getByLabelText("Ligado") as HTMLInputElement).disabled).toBe(true)
    })
})
