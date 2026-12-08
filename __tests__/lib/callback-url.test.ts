import { describe, expect, it } from "vitest"
import { authPageHref, safeCallbackUrl } from "@/lib/auth/callback-url"

describe("destino depois de entrar", () => {
    it("aceita só caminho relativo do app", () => {
        expect(safeCallbackUrl("/administracao/usuarios?x=1")).toBe("/administracao/usuarios?x=1")
    })

    it("recusa externo, protocolo relativo, raiz e as próprias telas de entrada", () => {
        for (const value of ["https://evil.com", "//evil.com", "/\\evil.com", "/", "/sign-in", "/sign-up?x=1", "", null]) expect(safeCallbackUrl(value)).toBe("/inicio")
    })

    it("leva o destino para o cadastro só quando não é o início", () => {
        expect(authPageHref("/sign-up", "/inicio")).toBe("/sign-up")
        expect(authPageHref("/sign-up", "/integracoes")).toBe("/sign-up?callbackUrl=%2Fintegracoes")
    })
})
