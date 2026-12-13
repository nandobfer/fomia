/**
 * @vitest-environment happy-dom
 */
import { afterEach, describe, expect, it, vi } from "vitest"
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"

/**
 * Sair: apaga os rascunhos das Receitas e encerra a sessão; com o `localStorage` bloqueado pelo navegador (o getter
 * lança `SecurityError`), o logout segue mesmo assim.
 */

const signOut = vi.fn(async () => undefined)
const assign = vi.fn()
vi.mock("next-auth/react", () => ({ signOut: () => signOut() }))

const { LogoutButton } = await import("@/features/auth/components/LogoutButton")
const { clearRecipeDrafts } = await import("@/features/receitas/drafts")

describe("Sair", () => {
    afterEach(() => {
        cleanup()
        vi.restoreAllMocks()
        signOut.mockClear()
        assign.mockClear()
    })

    it("apaga os rascunhos das Receitas e encerra a sessão", async () => {
        vi.spyOn(window.location, "assign").mockImplementation(assign)
        window.localStorage.setItem("fomia:receitas:u1:pedido", JSON.stringify("texto"))
        window.localStorage.setItem("outra-chave", "fica")
        render(<LogoutButton />)
        fireEvent.click(screen.getByRole("button", { name: "Sair" }))
        await waitFor(() => expect(assign).toHaveBeenCalled())
        expect(signOut).toHaveBeenCalled()
        expect(window.localStorage.getItem("fomia:receitas:u1:pedido")).toBeNull()
        expect(window.localStorage.getItem("outra-chave")).toBe("fica")
    })

    it("com o localStorage bloqueado, a limpeza não lança e o logout acontece", async () => {
        vi.spyOn(window.location, "assign").mockImplementation(assign)
        vi.spyOn(window, "localStorage", "get").mockImplementation(() => {
            throw new DOMException("bloqueado", "SecurityError")
        })
        expect(() => clearRecipeDrafts()).not.toThrow()
        render(<LogoutButton />)
        fireEvent.click(screen.getByRole("button", { name: "Sair" }))
        await waitFor(() => expect(assign).toHaveBeenCalled())
        expect(signOut).toHaveBeenCalled()
    })
})
