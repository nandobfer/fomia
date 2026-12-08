/**
 * @vitest-environment happy-dom
 */
import { afterEach, describe, expect, it } from "vitest"
import { cleanup, render, screen } from "@testing-library/react"
import { DEFAULT_LANDING_CONTENT } from "@/features/landing/content"
import { LandingPage } from "@/features/landing/components/LandingPage"

describe("página de apresentação (tela)", () => {
    afterEach(cleanup)

    it("sem sessão: começar leva ao cadastro aberto e mostra as seções na ordem publicada", () => {
        const content = { ...DEFAULT_LANDING_CONTENT, secoes: [{ id: "como-funciona" as const, visivel: true }, { id: "recursos" as const, visivel: false }, { id: "convite" as const, visivel: true }] }
        render(<LandingPage signedIn={false} signupOpen content={content} logos={{ dark: "/brand/logo.svg", light: "/brand/logo-claro.svg" }} />)
        expect(screen.getAllByRole("link", { name: /Começar agora/ })[0]!.getAttribute("href")).toBe("/sign-up")
        expect(screen.queryByRole("heading", { name: DEFAULT_LANDING_CONTENT.recursos.titulo })).toBeNull()
        expect(screen.getByRole("heading", { name: DEFAULT_LANDING_CONTENT.passos.titulo })).toBeTruthy()
        expect(screen.getAllByRole("link", { name: "Entrar" }).length).toBeGreaterThan(0)
    })

    it("com sessão: só o acesso ao app, sem Entrar", () => {
        render(<LandingPage signedIn signupOpen={false} content={DEFAULT_LANDING_CONTENT} logos={{ dark: "/brand/logo.svg", light: "/brand/logo-claro.svg" }} />)
        expect(screen.getAllByRole("link", { name: /Acessar o app/ })[0]!.getAttribute("href")).toBe("/inicio")
        expect(screen.queryByRole("link", { name: "Entrar" })).toBeNull()
    })
})
