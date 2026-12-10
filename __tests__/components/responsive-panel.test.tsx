/**
 * @vitest-environment happy-dom
 */
import { afterEach, describe, expect, it, vi } from "vitest"
import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { RESPONSIVE_PANEL_DESKTOP_CLASS, RESPONSIVE_PANEL_MOBILE_CLASS, RESPONSIVE_PANEL_OVERLAY_CLASS, ResponsivePanel } from "@/components/ui/responsive-panel"
import { CONFIRM_TOUCH_BUTTON_CLASS, ConfirmDialog } from "@/components/ui/confirm-dialog"

/** O ambiente simulado não mede layout: os modos são conferidos pelas classes (a medida real fica para a tela). */

describe("ResponsivePanel", () => {
    afterEach(cleanup)

    it("no celular abre de baixo (sheet), com até 85% da altura e a área segura da base", () => {
        render(
            <ResponsivePanel open onOpenChange={() => undefined} title="Arroz" footer={<button type="button">Salvar</button>}>
                Conteúdo
            </ResponsivePanel>,
        )
        const dialog = screen.getByRole("dialog", { name: "Arroz" })
        expect(dialog.getAttribute("data-mobile")).toBe("sheet")
        for (const token of ["inset-x-0", "bottom-0", "max-h-[85dvh]", "pb-[env(safe-area-inset-bottom)]"]) expect(dialog.className).toContain(token)
        expect(RESPONSIVE_PANEL_MOBILE_CLASS.sheet).not.toContain("inset-0")
        expect(screen.getByRole("button", { name: "Salvar" })).toBeTruthy()
    })

    it("tela cheia no celular e janela central a partir de md", () => {
        render(
            <ResponsivePanel open onOpenChange={() => undefined} title="Editar" mobile="fullscreen">
                Conteúdo
            </ResponsivePanel>,
        )
        const dialog = screen.getByRole("dialog", { name: "Editar" })
        expect(dialog.className).toContain("inset-0")
        expect(dialog.className).toContain("pt-[env(safe-area-inset-top)]")
        for (const token of ["md:left-1/2", "md:top-1/2", "md:max-h-[85dvh]", "md:max-w-lg", "md:rounded-lg"]) {
            expect(RESPONSIVE_PANEL_DESKTOP_CLASS).toContain(token)
            expect(dialog.className).toContain(token)
        }
    })

    it("entra e sai animado por classes (sem medir a tela): de baixo no celular, zoom na janela, saída mais curta", () => {
        const matchMedia = vi.fn()
        vi.stubGlobal("matchMedia", matchMedia)
        try {
            render(
                <ResponsivePanel open onOpenChange={() => undefined} title="Editar" mobile="fullscreen">
                    Conteúdo
                </ResponsivePanel>,
            )
            const dialog = screen.getByRole("dialog", { name: "Editar" })
            const tokens = dialog.className.split(/\s+/)
            expect(tokens).toEqual(expect.arrayContaining(["data-[state=open]:animate-in", "data-[state=closed]:animate-out", "data-[state=closed]:duration-150", "motion-reduce:animate-none"]))
            // Tela cheia: entrada e saída simétricas (desliza 1 rem).
            expect(RESPONSIVE_PANEL_MOBILE_CLASS.fullscreen).toContain("data-[state=open]:slide-in-from-bottom-4")
            expect(RESPONSIVE_PANEL_MOBILE_CLASS.fullscreen).toContain("data-[state=closed]:slide-out-to-bottom-4")
            expect(RESPONSIVE_PANEL_MOBILE_CLASS.sheet).toContain("data-[state=closed]:slide-out-to-bottom")
            expect(RESPONSIVE_PANEL_DESKTOP_CLASS).toContain("md:data-[state=open]:zoom-in-95")
            // O overlay esmaece junto e, fechando, não intercepta toques.
            for (const token of ["data-[state=closed]:fade-out-0", "data-[state=closed]:pointer-events-none", "motion-reduce:animate-none"]) expect(RESPONSIVE_PANEL_OVERLAY_CLASS).toContain(token)
            expect(matchMedia).not.toHaveBeenCalled()
        } finally {
            vi.unstubAllGlobals()
        }
    })

    it("fechar tem 44 px e avisa quem usa", () => {
        const onOpenChange = vi.fn()
        render(
            <ResponsivePanel open onOpenChange={onOpenChange} title="Arroz">
                Conteúdo
            </ResponsivePanel>,
        )
        const close = screen.getByRole("button", { name: "Fechar" })
        expect(close.className).toContain("h-11 w-11")
        fireEvent.click(close)
        expect(onOpenChange).toHaveBeenCalledWith(false)
    })
})

describe("ConfirmDialog touch", () => {
    afterEach(cleanup)

    it("com touch, os botões têm 44 px no celular; sem ele, ficam como antes", () => {
        const { unmount } = render(<ConfirmDialog open onOpenChange={() => undefined} title="Remover?" confirmLabel="Remover" cancelLabel="Cancelar" touch onConfirm={() => undefined} />)
        expect(CONFIRM_TOUCH_BUTTON_CLASS.split(" ")).toEqual(expect.arrayContaining(["h-11", "w-full"]))
        for (const name of ["Remover", "Cancelar"]) {
            const className = screen.getByRole("button", { name }).className.split(" ")
            expect(className).toEqual(expect.arrayContaining(["h-11", "w-full"]))
        }
        unmount()
        render(<ConfirmDialog open onOpenChange={() => undefined} title="Remover?" confirmLabel="Remover" cancelLabel="Cancelar" onConfirm={() => undefined} />)
        expect(screen.getByRole("button", { name: "Remover" }).className).not.toContain("h-11")
        expect(screen.getByRole("button", { name: "Cancelar" }).className).not.toContain("h-11")
    })
})
