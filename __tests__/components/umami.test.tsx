/** @vitest-environment happy-dom */
import { StrictMode } from "react"
import { cleanup, render } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"
import { UmamiNavigation } from "@/lib/observability/UmamiNavigation"
import { trackProductEvent } from "@/lib/observability/umami"

const pathname = vi.hoisted(() => vi.fn<() => string>())
vi.mock("next/navigation", () => ({ usePathname: pathname }))

afterEach(() => {
    cleanup()
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
    document.title = ""
})

describe("Umami", () => {
    it("ignora outras origens e páginas fora do catálogo", () => {
        const append = vi.spyOn(document.head, "appendChild").mockImplementation((node) => node)
        pathname.mockReturnValue("/receitas")
        const view = render(<UmamiNavigation />)
        vi.spyOn(window.location, "origin", "get").mockReturnValue("https://fomia.nandoburgos.dev")
        pathname.mockReturnValue("/administracao/usuarios/privado")
        view.rerender(<UmamiNavigation />)
        expect(append).not.toHaveBeenCalled()
    })

    it("carrega uma vez e envia só objetos fixos, inclusive ao navegar enquanto o script carrega", async () => {
        const origin = "https://fomia.nandoburgos.dev"
        vi.spyOn(window.location, "origin", "get").mockReturnValue(origin)
        document.title = "Nome privado"
        const append = vi.spyOn(document.head, "appendChild").mockImplementation((node) => node)
        const track = vi.fn()
        vi.stubGlobal("umami", { track })
        pathname.mockReturnValue("/receitas/507f1f77bcf86cd799439011?token=privado#privado")
        const view = render(<StrictMode><UmamiNavigation /></StrictMode>)
        trackProductEvent("receita-cozinhada")
        pathname.mockReturnValue("/minha-despensa")
        view.rerender(<StrictMode><UmamiNavigation /></StrictMode>)
        expect(append).toHaveBeenCalledTimes(1)
        const script = append.mock.calls[0][0] as HTMLScriptElement
        expect(script.src).toBe("https://analytics.nandoburgos.dev/script.js")
        expect(script.dataset.autoTrack).toBe("false")
        expect(script.referrerPolicy).toBe("no-referrer")
        expect(track).not.toHaveBeenCalled()
        script.dispatchEvent(new Event("load"))
        await Promise.resolve()
        const base = { website: "025c1ef9-bb5c-4293-a348-c905391cef52", hostname: "fomia.nandoburgos.dev", title: "FomIA", referrer: "" }
        expect(track.mock.calls).toEqual([
            [{ ...base, url: origin + "/receitas/detalhe" }],
            [{ ...base, url: origin + "/receitas/detalhe", name: "receita-cozinhada" }],
            [{ ...base, url: origin + "/minha-despensa" }],
        ])
    })
})
