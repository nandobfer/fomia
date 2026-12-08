import { beforeEach, describe, expect, it, vi } from "vitest"

/** Conteúdo da página de apresentação: schema, botões pela sessão, seções visíveis e a leitura pública que nunca falha. */

const find = vi.fn()
const create = vi.fn()
vi.mock("@/lib/db", () => ({ dbConnect: vi.fn(async () => undefined) }))
vi.mock("@/lib/db/models/LandingVersion", () => ({
    LandingVersion: {
        find: () => ({ sort: () => ({ limit: () => ({ lean: () => find() }) }) }),
        findOne: () => ({ lean: async () => null }),
        create: (...args: unknown[]) => create(...args),
    },
}))

const { DEFAULT_LANDING_CONTENT } = await import("@/features/landing/content")
const { landingContentSchema, landingPublishSchema } = await import("@/features/landing/schemas")
const { landingCtas } = await import("@/features/landing/utils/landing-cta")
const { landingNavItems, visibleLandingSections } = await import("@/features/landing/utils/landing-sections")
const { landingStore } = await import("@/features/landing/server/module")
const { getPublicLandingContent } = await import("@/features/landing/server/content")

describe("página de apresentação", () => {
    beforeEach(() => {
        find.mockReset()
        create.mockReset()
    })

    it("o conteúdo de fábrica é válido e publicável", () => {
        expect(landingContentSchema.safeParse(DEFAULT_LANDING_CONTENT).success).toBe(true)
        expect(landingPublishSchema.parse({ conteudo: DEFAULT_LANDING_CONTENT }).notas).toBe("")
    })

    it("recusa seção repetida ou faltando e recurso a mais", () => {
        const secoes = [{ id: "recursos", visivel: true }, { id: "recursos", visivel: true }, { id: "convite", visivel: true }]
        expect(landingContentSchema.safeParse({ ...DEFAULT_LANDING_CONTENT, secoes }).success).toBe(false)
        const itens = Array.from({ length: 10 }, (_, index) => ({ id: `r${index}`, icone: "bot", titulo: "T", texto: "X" }))
        expect(landingContentSchema.safeParse({ ...DEFAULT_LANDING_CONTENT, recursos: { ...DEFAULT_LANDING_CONTENT.recursos, itens } }).success).toBe(false)
    })

    it("botões pela sessão e pelo cadastro", () => {
        const labels = DEFAULT_LANDING_CONTENT.botoes
        expect(landingCtas({ signedIn: true, signupOpen: true, labels })).toEqual({ primary: { label: labels.acessar, href: "/inicio" }, secondary: null })
        expect(landingCtas({ signedIn: false, signupOpen: true, labels }).primary.href).toBe("/sign-up")
        expect(landingCtas({ signedIn: false, signupOpen: false, labels }).primary.href).toBe("/sign-in")
    })

    it("seção escondida some da página e do menu; o convite não tem âncora", () => {
        const content = { ...DEFAULT_LANDING_CONTENT, secoes: [{ id: "convite" as const, visivel: true }, { id: "recursos" as const, visivel: false }, { id: "como-funciona" as const, visivel: true }] }
        expect(visibleLandingSections(content.secoes)).toEqual(["convite", "como-funciona"])
        expect(landingNavItems(content).map((item) => item.href)).toEqual(["#como-funciona"])
    })

    it("publicação concorrente: a segunda versão igual devolve false (409 na lib)", async () => {
        create.mockRejectedValueOnce(Object.assign(new Error("E11000"), { code: 11000 }))
        expect(await landingStore.create({ versao: 2, conteudo: {}, publicadoPor: "u", publicadoEm: new Date() })).toBe(false)
    })

    it("leitura pública: sem publicação ou com o banco fora do ar, vale o conteúdo de fábrica", async () => {
        find.mockResolvedValueOnce([])
        expect(await getPublicLandingContent()).toEqual(DEFAULT_LANDING_CONTENT)
        find.mockRejectedValueOnce(new Error("banco fora do ar"))
        expect(await getPublicLandingContent()).toEqual(DEFAULT_LANDING_CONTENT)
    })

    it("leitura pública: a versão vigente publicada", async () => {
        const conteudo = { ...DEFAULT_LANDING_CONTENT, rodape: { frase: "Nova frase" } }
        find.mockResolvedValueOnce([{ versao: 3, conteudo, notas: "", publicadoPor: "u", publicadoEm: new Date() }])
        expect((await getPublicLandingContent()).rodape.frase).toBe("Nova frase")
    })
})
