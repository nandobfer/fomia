import { beforeEach, describe, expect, it, vi } from "vitest"
import { expandPermissions } from "@nandobfer/perfix"
import type { AuthContext } from "@/lib/auth/context"

const getAuthContext = vi.fn<() => Promise<AuthContext | null>>()
const isTermsAcceptancePending = vi.fn(async () => false)
vi.mock("@/lib/auth/context", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/lib/auth/context")>()), getAuthContext: () => getAuthContext() }))
vi.mock("@/features/legal/server/current", () => ({ isTermsAcceptancePending: (...args: unknown[]) => isTermsAcceptancePending(...(args as [])) }))

const { authorizeIntegrationRequest, permissionCheckFor } = await import("@/lib/integrations/authorize")

const context = (permissions: string[]): AuthContext => ({
    userId: "665f00000000000000000001",
    user: { id: "665f00000000000000000001", nome: "Ana", email: "ana@exemplo.com", aceiteTermosVersao: 1 },
    roles: [],
    effective: expandPermissions([{ id: "r", slug: "r", nome: "R", permissoes: permissions, escopos: [], posicao: 0, ativo: true }] as never),
})

const request = new Request("http://app.test/api/integrations")

describe("autorização da central pelo Perfix", () => {
    beforeEach(() => {
        getAuthContext.mockReset()
        isTermsAcceptancePending.mockResolvedValue(false)
    })

    it("sem sessão: 401", async () => {
        getAuthContext.mockResolvedValue(null)
        const result = await authorizeIntegrationRequest(request, "view", null)
        expect((result as Response).status).toBe(401)
    })

    it("com os termos pendentes: 403", async () => {
        getAuthContext.mockResolvedValue(context(["integrations.view"]))
        isTermsAcceptancePending.mockResolvedValue(true)
        const result = (await authorizeIntegrationRequest(request, "view", null)) as Response
        expect(result.status).toBe(403)
        expect(await result.json()).toMatchObject({ code: "TERMS_ACCEPTANCE_REQUIRED" })
    })

    it("ver libera ver, mas editar exige integrations.edit", async () => {
        getAuthContext.mockResolvedValue(context(["integrations.view"]))
        expect(await authorizeIntegrationRequest(request, "view", null)).toEqual({ id: "665f00000000000000000001" })
        expect(((await authorizeIntegrationRequest(request, "edit", null)) as Response).status).toBe(403)
        expect(((await authorizeIntegrationRequest(request, "reveal", null)) as Response).status).toBe(403)
    })

    it("coringa do administrador libera tudo", () => {
        const check = permissionCheckFor(context(["*"]))
        for (const action of ["view", "edit", "explore", "test", "logs", "run", "reveal"] as const) expect(check(action, {} as never)).toBe(true)
    })
})
