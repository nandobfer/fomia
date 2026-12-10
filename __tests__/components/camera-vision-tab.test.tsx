/**
 * @vitest-environment happy-dom
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { withQuery } from "../helpers/despensa-api"

/**
 * Aba "Câmera da foto" do hub Agentes: os dois modelos na escolha (no visual dos provedores, com o tamanho do
 * download), trocar o modelo e salvar grava pela rota da configuração; carga com erro oferece tentar de novo.
 */

const api = vi.hoisted(() => ({ get: vi.fn(), put: vi.fn() }))

vi.mock("@nandobfer/integracoes/ia/react", () => ({
    AiProviderTabs: ({ extraOptions, value, onChange, disabled }: { extraOptions: { value: string; label: string }[]; value: string | null; onChange: (next: string) => void; disabled?: boolean }) => (
        <div role="radiogroup" aria-label="Modelo">
            {extraOptions.map((option) => (
                <button key={option.value} type="button" role="radio" aria-checked={option.value === value} disabled={disabled} onClick={() => onChange(option.value)}>
                    {option.label}
                </button>
            ))}
        </div>
    ),
}))
vi.mock("@/lib/api", async (original) => ({ ...(await original<typeof import("@/lib/api")>()), api }))

const { CameraVisionTab } = await import("@/features/despensa/components/CameraVisionTab")

const dto = (settings: { enabled: boolean; model: string }) => ({ data: { success: true, data: { settings, isDefault: false } } })

describe("aba Câmera da foto", () => {
    beforeEach(() => {
        api.get.mockReset()
        api.put.mockReset()
    })
    afterEach(cleanup)

    it("mostra os dois modelos com o download e salva a troca", async () => {
        api.get.mockResolvedValue(dto({ enabled: true, model: "magic-touch" }))
        api.put.mockImplementation(async (_url: string, body: unknown) => dto(body as { enabled: boolean; model: string }))
        render(withQuery(<CameraVisionTab onDirtyChange={() => undefined} />))
        const classic = await screen.findByRole("radio", { name: /MagicTouch clássico · 21,2 MB/ })
        expect(classic.getAttribute("aria-checked")).toBe("true")
        const split = screen.getByRole("radio", { name: /Interactive Segmenter · 45,5 MB/ })
        expect((screen.getByRole("button", { name: "Salvar" }) as HTMLButtonElement).disabled).toBe(true)
        fireEvent.click(split)
        expect(await screen.findByText(/download de 30 MB e reconhecimento mais lento/)).toBeTruthy()
        fireEvent.click(screen.getByRole("button", { name: "Salvar" }))
        await waitFor(() => expect(api.put).toHaveBeenCalledWith("/despensa/camera/configuracao", { enabled: true, model: "interactive-segmentation" }))
    })

    it("desligado, a escolha do modelo fica desabilitada e o texto explica o botão manual", async () => {
        api.get.mockResolvedValue(dto({ enabled: false, model: "magic-touch" }))
        render(withQuery(<CameraVisionTab onDirtyChange={() => undefined} />))
        expect(((await screen.findByRole("radio", { name: /MagicTouch/ })) as HTMLButtonElement).disabled).toBe(true)
        expect(screen.getByText(/Desligado: a câmera só tira a foto pelo botão/)).toBeTruthy()
    })

    it("erro ao carregar oferece tentar de novo", async () => {
        api.get.mockRejectedValueOnce(new Error("falhou")).mockResolvedValue(dto({ enabled: true, model: "magic-touch" }))
        render(withQuery(<CameraVisionTab onDirtyChange={() => undefined} />))
        fireEvent.click(await screen.findByRole("button", { name: "Tentar novamente" }, { timeout: 3000 }))
        expect(await screen.findByRole("radio", { name: /MagicTouch/ })).toBeTruthy()
    })
})
