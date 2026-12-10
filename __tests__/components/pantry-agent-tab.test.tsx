/**
 * @vitest-environment happy-dom
 */
import { afterEach, describe, expect, it, vi } from "vitest"
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import type { AiModelDto } from "@nandobfer/integracoes/ia"
import { withQuery } from "../helpers/despensa-api"

/**
 * Aba do Agente de Despensa: o modelo que sabidamente não lê imagem some da escolha; o de modalidade desconhecida
 * aparece e, escolhido, mostra o aviso para conferir com um envio com foto.
 */

const MODELS: AiModelDto[] = [
    { id: "visao", name: "Com visão", variants: [], group: null, contextWindow: null, free: false, inputModalities: ["text", "image/png"] },
    { id: "texto", name: "Só texto", variants: [], group: null, contextWindow: null, free: false, inputModalities: ["text"] },
    { id: "desconhecido", name: "Desconhecido", variants: [], group: null, contextWindow: null, free: false },
]

vi.mock("@nandobfer/integracoes/ia/react", () => ({
    useAiProviderStatuses: () => ({
        providers: [
            { id: "gemini", integrationId: "ai_gemini", name: "Gemini", configured: true, connected: true },
            { id: "jev", integrationId: "ai_jev", name: "JEV", configured: true, connected: true },
        ],
    }),
    useAiModels: () => ({ data: MODELS, isLoading: false, isError: false, error: null }),
    AiProviderTabs: ({ providers, allowed }: { providers: { id: string; name: string }[]; allowed: string[] }) => <p>Provedores: {providers.filter((item) => allowed.includes(item.id)).map((item) => item.name).join(",")}</p>,
    ModelPickerField: ({ models, onPick }: { models: { data?: AiModelDto[] }; onPick: (model: AiModelDto) => void }) => (
        <div>
            {(models.data ?? []).map((model) => (
                <button key={model.id} type="button" onClick={() => onPick(model)}>
                    {model.name}
                </button>
            ))}
        </div>
    ),
    VariantSelectField: () => null,
    FallbackModelsField: ({ models }: { models: { data?: AiModelDto[] } }) => <p>Reservas: {(models.data ?? []).map((model) => model.id).join(",")}</p>,
    TemperatureInput: () => null,
}))
vi.mock("@/lib/api", async (original) => ({
    ...(await original<typeof import("@/lib/api")>()),
    api: {
        get: async () => ({ data: { success: true, data: { settings: { enabled: true, provider: "gemini", model: null, agent: null, variant: null, temperature: null, maxOutputTokens: null, fallbacks: [], instrucoes: "" }, isDefault: false, disponivel: false, motivo: "Escolha o modelo" } } }),
        put: vi.fn(),
    },
}))

const { PantryAgentTab } = await import("@/features/despensa/components/PantryAgentTab")

describe("aba do Agente de Despensa", () => {
    afterEach(cleanup)

    it("esconde o modelo sem imagem e avisa no de modalidade desconhecida", async () => {
        render(withQuery(<PantryAgentTab onDirtyChange={() => undefined} />))
        expect(await screen.findByRole("button", { name: "Com visão" })).toBeTruthy()
        expect(screen.getByText("Provedores: Gemini")).toBeTruthy()
        expect(screen.queryByRole("button", { name: "Só texto" })).toBeNull()
        expect(screen.getByText("Reservas: visao,desconhecido")).toBeTruthy()
        expect(screen.queryByText(/Não sabemos se este modelo lê imagens/)).toBeNull()

        fireEvent.click(screen.getByRole("button", { name: "Desconhecido" }))
        expect(await screen.findByText("Não sabemos se este modelo lê imagens. Faça um envio com foto para conferir.")).toBeTruthy()

        // O aviso sai animado (`Collapse`): some quando a saída termina.
        fireEvent.click(screen.getByRole("button", { name: "Com visão" }))
        await waitFor(() => expect(screen.queryByText(/Não sabemos se este modelo lê imagens/)).toBeNull())
    })
})
