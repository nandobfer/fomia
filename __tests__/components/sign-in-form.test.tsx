/**
 * @vitest-environment happy-dom
 */
import { afterEach, describe, expect, it, vi } from "vitest"
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"

const signIn = vi.fn()
vi.mock("next-auth/react", () => ({ signIn: (...args: unknown[]) => signIn(...args) }))
vi.mock("@/features/auth/navigate", () => ({ navigateTo: vi.fn() }))

const { SignInForm } = await import("@/features/auth/components/SignInForm")

describe("tela de entrada", () => {
    afterEach(() => {
        cleanup()
        signIn.mockReset()
    })

    it("mostra só os métodos ligados e o link de cadastro quando aberto", () => {
        render(<SignInForm callbackUrl={null} initialError={null} methods={{ emailPassword: false, google: true }} signupOpen={false} />)
        expect(screen.queryByLabelText("E-mail")).toBeNull()
        expect(screen.getByRole("button", { name: /Entrar com Google/ })).toBeTruthy()
        expect(screen.queryByText("Criar conta")).toBeNull()
    })

    it("senha errada mostra a mensagem sem revelar se o e-mail existe", async () => {
        signIn.mockResolvedValue({ error: "CredentialsSignin", code: "credentials", ok: false })
        render(<SignInForm callbackUrl={null} initialError={null} methods={{ emailPassword: true, google: false }} signupOpen />)
        fireEvent.change(screen.getByLabelText("E-mail"), { target: { value: "ana@exemplo.com" } })
        fireEvent.change(screen.getByLabelText("Senha"), { target: { value: "errada" } })
        fireEvent.click(screen.getByRole("button", { name: "Entrar" }))
        await waitFor(() => expect(screen.getByRole("alert").textContent).toBe("E-mail ou senha inválidos."))
        expect(screen.getByText("Criar conta")).toBeTruthy()
    })
})
