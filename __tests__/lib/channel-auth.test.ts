import { describe, expect, it } from "vitest"
import { expandPermissions } from "@nandobfer/perfix"
import { isChannelAuthorized } from "@/lib/pusher/channel-auth"
import type { AuthContext } from "@/lib/auth/context"

const auth = (permissions: string[]): AuthContext => ({
    userId: "u1",
    user: { id: "u1", nome: "Ana", email: "ana@exemplo.com", aceiteTermosVersao: null },
    roles: [],
    effective: expandPermissions([{ id: "r", slug: "r", nome: "R", permissoes: permissions, escopos: [], posicao: 0, ativo: true }] as never),
})
const exists = { integrationExists: async (id: string) => id === "smtp" }

describe("canais privados do Pusher", () => {
    it("sem sessão nada é autorizado", async () => {
        expect(await isChannelAuthorized("private-app", null, exists)).toBe(false)
    })

    it("private-app vale para qualquer conta logada", async () => {
        expect(await isChannelAuthorized("private-app", auth([]), exists)).toBe(true)
    })

    it("canal de integração exige integrations.view e uma integração existente", async () => {
        expect(await isChannelAuthorized("private-integration-smtp", auth([]), exists)).toBe(false)
        expect(await isChannelAuthorized("private-integration-smtp", auth(["integrations.view"]), exists)).toBe(true)
        expect(await isChannelAuthorized("private-integration-nada", auth(["integrations.view"]), exists)).toBe(false)
    })

    it("canal da conta só para a própria conta; desconhecido é negado", async () => {
        expect(await isChannelAuthorized("private-user-u1", auth([]), exists)).toBe(true)
        expect(await isChannelAuthorized("private-user-u2", auth(["*"]), exists)).toBe(false)
        expect(await isChannelAuthorized("private-qualquer", auth(["*"]), exists)).toBe(false)
    })
})
