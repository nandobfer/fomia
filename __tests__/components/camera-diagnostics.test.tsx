/**
 * @vitest-environment happy-dom
 */
import { afterEach, describe, expect, it, vi } from "vitest"
import { cleanup, render, screen, waitFor } from "@testing-library/react"
import { CameraDiagnostics, cameraDiagnosticsLines, classifyCameras, useCameraDiagnostics } from "@/components/ui/camera/camera-diagnostics"

/** Painel `?diagnostico=camera`: o que o navegador entregou (foco, zoom, câmeras) e os números do app. */

const fakeTrack = (settings: Record<string, unknown>, capabilities: Record<string, unknown>) =>
    ({ label: "camera2 0, facing back", getSettings: () => settings, getCapabilities: () => capabilities }) as unknown as MediaStreamTrack

function Harness({ track }: { track: MediaStreamTrack | null }) {
    const enabled = useCameraDiagnostics()
    return enabled ? <CameraDiagnostics track={track} extra={() => ({ nitidez: "0.123" })} /> : null
}

describe("Painel de diagnóstico da câmera", () => {
    afterEach(() => {
        cleanup()
        window.history.replaceState(null, "", "/")
    })

    it("linhas: câmera, resolução, foco efetivo e faixa, foco mínimo usado, zoom do sensor, números do app e traseiras", () => {
        const track = fakeTrack({ width: 1920, height: 1080, focusMode: "manual", focusDistance: 0.3, zoom: 2.3 }, { focusMode: ["continuous", "manual"], focusDistance: { min: 0.15, max: 10, step: 0.01 }, zoom: { min: 1, max: 10, step: 0.1 } })
        const lines = cameraDiagnosticsLines(track, { back: ["camera2 0, facing back"], unknown: [] }, { "zoom de abertura": "1.7×" })
        expect(lines).toEqual([
            "câmera: camera2 0, facing back",
            "resolução: 1920×1080",
            "foco: manual (modos: continuous, manual)",
            "distância de foco (m): atual 0.30 · faixa 0.15–10.00 passo 0.01",
            "foco mínimo usado: 0.15 m",
            "zoom do sensor: 2.30 · faixa 1.00–10.00 passo 0.10",
            "pontos de foco: não",
            "zoom de abertura: 1.7×",
            "traseiras (1): camera2 0, facing back",
        ])
    })

    it("sem track: câmera desligada; foco mínimo implausível não é usado", () => {
        expect(cameraDiagnosticsLines(null, { back: [], unknown: [] }, {})).toEqual(["Câmera desligada", "traseiras (0): —"])
        const lines = cameraDiagnosticsLines(fakeTrack({}, { focusDistance: { min: 0, max: 10 } }), { back: [], unknown: [] }, {})
        expect(lines).toContain("foco mínimo usado: —")
    })

    it("câmeras: frontal identificada não conta como traseira; sem orientação no rótulo vai à parte", () => {
        const front = classifyCameras([{ kind: "videoinput", label: "camera2 1, facing front", deviceId: "f" }])
        expect(front).toEqual({ back: [], unknown: [] })
        expect(cameraDiagnosticsLines(null, front, {})).toContain("traseiras (0): —")
        const mixed = classifyCameras([
            { kind: "videoinput", label: "camera2 1, facing front", deviceId: "f" },
            { kind: "videoinput", label: "camera2 0, facing back", deviceId: "b" },
            { kind: "videoinput", label: "", deviceId: "abcdef123456" },
            { kind: "audioinput", label: "Microfone", deviceId: "m" },
        ])
        expect(mixed).toEqual({ back: ["camera2 0, facing back"], unknown: ["abcdef12"] })
        expect(cameraDiagnosticsLines(null, mixed, {})).toEqual(["Câmera desligada", "traseiras (1): camera2 0, facing back", "orientação desconhecida (1): abcdef12"])
    })

    it("só aparece com ?diagnostico=camera e não recebe toques", async () => {
        Object.defineProperty(navigator, "mediaDevices", { configurable: true, value: { enumerateDevices: vi.fn(async () => []) } })
        const track = fakeTrack({ focusMode: "continuous" }, { focusMode: ["continuous"] })
        render(<Harness track={track} />)
        expect(screen.queryByTestId("camera-diagnostics")).toBeNull()
        cleanup()
        window.history.replaceState(null, "", "/?diagnostico=camera")
        render(<Harness track={track} />)
        const panel = screen.getByTestId("camera-diagnostics")
        expect(panel.className).toContain("pointer-events-none")
        await waitFor(() => expect(panel.textContent).toContain("foco: continuous (modos: continuous)"))
        expect(panel.textContent).toContain("nitidez: 0.123")
    })
})
