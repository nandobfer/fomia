import { beforeEach, describe, expect, it, vi } from "vitest"
import { Types } from "mongoose"

/**
 * Regras das contas: a primeira vira administradora (cadastro aberto sem perfil padrão nem termos); depois dela o
 * cadastro exige perfil padrão e termos publicados; o login nunca revela se o e-mail existe.
 */

const adminRoleId = new Types.ObjectId()
const memberRoleId = new Types.ObjectId()
const users: { _id: Types.ObjectId; email: string; nome: string; senhaHash?: string; roleIds: Types.ObjectId[]; ativo: boolean; aceiteTermos?: unknown }[] = []

const lean = <T>(value: T) => ({ lean: async () => value, select: () => ({ lean: async () => value }) })

vi.mock("@/lib/db", () => ({ dbConnect: vi.fn(async () => undefined) }))
vi.mock("@/lib/audit/record", () => ({ recordAudit: vi.fn(async () => undefined) }))
vi.mock("@/lib/db/models/Role", () => ({
    Role: { findOne: ({ slug }: { slug: string }) => lean(slug === "administrador" ? { _id: adminRoleId } : null) },
}))
vi.mock("@/lib/db/models/User", () => ({
    User: {
        exists: async (filter: { email?: string }) => (filter.email ? users.some((user) => user.email === filter.email) : users.length > 0),
        findOne: ({ email }: { email: string }) => lean(users.find((user) => user.email === email) ?? null),
        updateOne: async () => ({ matchedCount: 1 }),
        create: async (doc: Omit<(typeof users)[number], "_id" | "ativo">) => {
            const user = { _id: new Types.ObjectId(), ativo: true, ...doc }
            users.push(user)
            return user
        },
    },
}))
const defaultSignupRoleId = vi.fn<() => Promise<string | null>>(async () => null)
const currentLegalVersion = vi.fn<() => Promise<number | null>>(async () => null)
vi.mock("@/features/auth/server/signup-settings", () => ({ defaultSignupRoleId: () => defaultSignupRoleId() }))
vi.mock("@/features/legal/server/current", () => ({ currentLegalVersion: () => currentLegalVersion() }))

const { authorizeCredentials, registerAccount, signupStatus } = await import("@/features/auth/server/accounts")

const input = (email: string) => ({ nome: "Ana Souza", email, senha: "senha-forte-1", confirmarSenha: "senha-forte-1", aceiteTermos: true, versaoTermos: null })

describe("contas de acesso", () => {
    beforeEach(() => {
        users.length = 0
        defaultSignupRoleId.mockResolvedValue(null)
        currentLegalVersion.mockResolvedValue(null)
    })

    it("a primeira conta vira administradora mesmo sem perfil padrão nem termos", async () => {
        expect(await signupStatus()).toEqual({ open: true, first: true, termsVersion: null })
        await registerAccount(input("ana@exemplo.com"))
        expect(users[0]!.roleIds.map(String)).toEqual([String(adminRoleId)])
    })

    it("depois da primeira, o cadastro fecha sem perfil padrão ou sem termos", async () => {
        await registerAccount(input("ana@exemplo.com"))
        expect((await signupStatus()).open).toBe(false)
        await expect(registerAccount(input("bia@exemplo.com"))).rejects.toMatchObject({ status: 409, code: "SIGNUP_UNAVAILABLE" })

        defaultSignupRoleId.mockResolvedValue(String(memberRoleId))
        currentLegalVersion.mockResolvedValue(3)
        expect(await signupStatus()).toEqual({ open: true, first: false, termsVersion: 3 })
        await registerAccount({ ...input("bia@exemplo.com"), versaoTermos: 3 })
        expect(users[1]!.roleIds.map(String)).toEqual([String(memberRoleId)])
        expect(users[1]!.aceiteTermos).toMatchObject({ versao: 3 })
    })

    it("recusa o aceite de uma versão antiga dos termos", async () => {
        await registerAccount(input("ana@exemplo.com"))
        defaultSignupRoleId.mockResolvedValue(String(memberRoleId))
        currentLegalVersion.mockResolvedValue(4)
        await expect(registerAccount({ ...input("bia@exemplo.com"), versaoTermos: 3 })).rejects.toMatchObject({ code: "LEGAL_VERSION_OUTDATED" })
    })

    it("e-mail repetido é recusado", async () => {
        await registerAccount(input("ana@exemplo.com"))
        await expect(registerAccount(input("ana@exemplo.com"))).rejects.toMatchObject({ code: "EMAIL_TAKEN" })
    })

    it("login: senha certa entra; errada e e-mail desconhecido dão o mesmo resultado", async () => {
        await registerAccount(input("ana@exemplo.com"))
        expect(await authorizeCredentials({ email: "ana@exemplo.com", senha: "senha-forte-1" })).toMatchObject({ status: "ok" })
        expect(await authorizeCredentials({ email: "ana@exemplo.com", senha: "errada" })).toEqual({ status: "invalid" })
        expect(await authorizeCredentials({ email: "ninguem@exemplo.com", senha: "errada" })).toEqual({ status: "invalid" })
    })

    it("conta desativada com a senha certa é avisada como sem acesso", async () => {
        await registerAccount(input("ana@exemplo.com"))
        users[0]!.ativo = false
        expect(await authorizeCredentials({ email: "ana@exemplo.com", senha: "senha-forte-1" })).toEqual({ status: "inactive" })
    })
})
