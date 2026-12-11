import { beforeEach, describe, expect, it, vi } from "vitest"
import { Types } from "mongoose"
import { NextRequest } from "next/server"
import { memoryModel } from "../helpers/memory-model"
import { memoryTransaction } from "../helpers/memory-transaction"
import { EMPTY_NUTRITION } from "@/features/despensa/schemas"

/**
 * Privacidade da despensa: cada pessoa só vê, altera e remove os próprios itens e fotos (outra pessoa, inclusive o
 * administrador, recebe 404) e as rotas exigem a permissão `pantry.use`.
 */

const items = memoryModel()
const submissions = memoryModel()
const trash = memoryModel()
const deleteFile = vi.fn(async () => undefined)
const recordAudit = vi.fn(async () => undefined)
const ana = new Types.ObjectId().toHexString()
const bia = new Types.ObjectId().toHexString()
let session: { userId: string; permissions: string[] } = { userId: ana, permissions: ["pantry.use"] }

vi.mock("@/lib/db", () => ({ dbConnect: vi.fn(async () => undefined) }))
vi.mock("@/lib/db/models/PantryItem", () => ({ PantryItem: items }))
vi.mock("@/lib/db/models/PantrySubmission", () => ({ PantrySubmission: submissions }))
vi.mock("@/lib/db/models/PantryStorageTrash", () => ({ PantryStorageTrash: trash }))
vi.mock("@/lib/db/transaction", () => ({ withTransaction: memoryTransaction(items, submissions, trash) }))
vi.mock("@nandobfer/integracoes/storage-s3/server", () => ({ deleteFile, getFileObject: async () => ({ body: null, contentLength: 0 }) }))
vi.mock("@/lib/audit/record", () => ({ recordAudit }))
vi.mock("@/features/legal/server/current", () => ({ isTermsAcceptancePending: async () => false }))
vi.mock("@/lib/auth/context", async (original) => {
    const actual = await original<typeof import("@/lib/auth/context")>()
    return {
        ...actual,
        requireAuth: async () => ({ userId: session.userId, user: { id: session.userId, nome: "x", email: "x@x", aceiteTermosVersao: 1 }, roles: [], effective: new Set(session.permissions) }),
    }
})

const service = await import("@/features/despensa/server/items")
const itemRoute = await import("@/app/api/despensa/itens/[id]/route")
const listRoute = await import("@/app/api/despensa/itens/route")
const photoRoute = await import("@/app/api/despensa/itens/[id]/fotos/[fotoId]/route")
const submissionPhotoRoute = await import("@/app/api/despensa/envio/fotos/[fotoId]/route")
const coverRoute = await import("@/app/api/despensa/itens/[id]/capa/route")
const deparaReadRoute = await import("@/app/api/despensa/envio/depara/ler/route")
const deparaConcludeRoute = await import("@/app/api/despensa/envio/depara/concluir/route")

const seed = (userId: string, nome: string, categorias: string[] = []) =>
    items.seed({ userId: new Types.ObjectId(userId), nome, nomeNormalizado: nome.toLowerCase(), quantidade: 1, embalagem: "pacote", conteudoValor: 1, conteudoUnidade: "kg", categorias, categoriasNormalizadas: categorias.map((value) => value.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase()), versao: 0, marca: null, codigoBarras: null, nutricional: { ...EMPTY_NUTRITION }, nutricionalExtra: [], fotos: [{ id: "f1", key: `despensa/${userId}/itens/x/f1.jpg`, mediaType: "image/jpeg" }] })
const params = <T>(value: T) => ({ params: Promise.resolve(value) })
const request = (url: string, init?: RequestInit) => new NextRequest(new URL(url, "http://localhost"), init as ConstructorParameters<typeof NextRequest>[1])

describe("privacidade da despensa", () => {
    beforeEach(() => {
        items.reset()
        submissions.reset()
        trash.reset()
        vi.clearAllMocks()
        session = { userId: ana, permissions: ["pantry.use"] }
    })

    it("a lista só traz os itens da própria pessoa", async () => {
        seed(ana, "Arroz")
        seed(bia, "Feijão")
        expect((await service.listPantryItems(ana, { busca: "", categorias: [] })).map((item) => item.nome)).toEqual(["Arroz"])
        const response = await listRoute.GET(request("/api/despensa/itens"), params({}))
        expect((await response.json()).data.map((item: { nome: string }) => item.nome)).toEqual(["Arroz"])
    })

    it("ajustar, remover e ver a foto de item de outra pessoa respondem 404, sem mudar nada", async () => {
        const other = seed(bia, "Feijão")
        const id = String(other._id)
        const patch = await itemRoute.PATCH(request(`/api/despensa/itens/${id}`, { method: "PATCH", body: JSON.stringify({ quantidadeEmbalagens: 9 }) }), params({ id }))
        expect(patch.status).toBe(404)
        const del = await itemRoute.DELETE(request(`/api/despensa/itens/${id}`, { method: "DELETE" }), params({ id }))
        expect(del.status).toBe(404)
        const foto = await photoRoute.GET(request(`/api/despensa/itens/${id}/fotos/f1`), params({ id, fotoId: "f1" }))
        expect(foto.status).toBe(404)
        expect(items.docs[0]).toMatchObject({ quantidade: 1 })
        expect(deleteFile).not.toHaveBeenCalled()
    })

    it("código de outra conta não aparece e a capa do item de outra pessoa não muda (404)", async () => {
        const other = seed(bia, "Feijão")
        other.codigoBarras = "7891000100103"
        other.fotos = [
            { id: "f1", key: "k1", mediaType: "image/jpeg", capa: true },
            { id: "f2", key: "k2", mediaType: "image/jpeg", capa: false },
        ]
        const list = await listRoute.GET(request("/api/despensa/itens?codigo=7891000100103"), params({}))
        expect((await list.json()).data).toEqual([])
        const id = String(other._id)
        const cover = await coverRoute.PUT(request(`/api/despensa/itens/${id}/capa`, { method: "PUT", body: JSON.stringify({ fotoId: "f2" }) }), params({ id }))
        expect(cover.status).toBe(404)
        expect((items.docs[0]!.fotos as { capa: boolean }[]).map((foto) => foto.capa)).toEqual([true, false])
        expect(recordAudit).not.toHaveBeenCalled()
    })

    it("a dona troca a capa: só uma foto é capa, a versão sobe e a auditoria registra", async () => {
        const own = seed(ana, "Arroz")
        own.fotos = [
            { id: "f1", key: "k1", mediaType: "image/jpeg" },
            { id: "f2", key: "k2", mediaType: "image/jpeg" },
        ]
        const id = String(own._id)
        const response = await coverRoute.PUT(request(`/api/despensa/itens/${id}/capa`, { method: "PUT", body: JSON.stringify({ fotoId: "f2" }) }), params({ id }))
        expect(response.status).toBe(200)
        expect((await response.json()).data.fotos).toEqual([
            { id: "f1", capa: false },
            { id: "f2", capa: true },
        ])
        expect(items.docs[0]).toMatchObject({ versao: 1 })
        expect(recordAudit).toHaveBeenCalledWith(expect.objectContaining({ acao: "DEFINIR_CAPA_DESPENSA", antes: { capa: "f1" }, depois: { capa: "f2" } }))
        const missing = await coverRoute.PUT(request(`/api/despensa/itens/${id}/capa`, { method: "PUT", body: JSON.stringify({ fotoId: "nao-existe" }) }), params({ id }))
        expect(missing.status).toBe(404)
        expect(await missing.json()).toMatchObject({ code: "PHOTO_NOT_FOUND" })
    })

    it("depara de outra pessoa: ler e concluir respondem 404 sem mudar nada", async () => {
        const mine = seed(ana, "Arroz")
        const envio = submissions.seed({ userId: new Types.ObjectId(bia), status: "conferencia", modo: "nota", texto: "", fotos: [], propostas: [], linhasNota: [{ chave: "l1", descricao: "ARROZ", codigo: null, quantidadeNota: 1, unidadeNota: "UN", valor: null, item: {} }], deparaLeituras: [], revisao: 2 })
        const body = { id: String(envio._id), revisao: 2 }
        const readResponse = await deparaReadRoute.POST(request("/api/despensa/envio/depara/ler", { method: "POST", body: JSON.stringify({ ...body, chave: "l1" }) }), params({}))
        expect(readResponse.status).toBe(404)
        const conclude = await deparaConcludeRoute.POST(request("/api/despensa/envio/depara/concluir", { method: "POST", body: JSON.stringify({ ...body, linhas: [{ chave: "l1", destino: { tipo: "existente", id: String(mine._id), quantidade: 1 } }] }) }), params({}))
        expect(conclude.status).toBe(404)
        expect(submissions.docs[0]).toMatchObject({ revisao: 2, status: "conferencia" })
        expect(items.docs[0]).toMatchObject({ quantidade: 1, versao: 0 })
    })

    it("o administrador também não alcança a despensa de outra pessoa", async () => {
        const other = seed(bia, "Feijão")
        session = { userId: ana, permissions: ["*"] }
        const id = String(other._id)
        const del = await itemRoute.DELETE(request(`/api/despensa/itens/${id}`, { method: "DELETE" }), params({ id }))
        expect(del.status).toBe(404)
        expect(items.docs).toHaveLength(1)
    })

    it("a dona ajusta (zero vale) e remove com as fotos, com auditoria", async () => {
        const own = seed(ana, "Arroz")
        const id = String(own._id)
        const patch = await itemRoute.PATCH(request(`/api/despensa/itens/${id}`, { method: "PATCH", body: JSON.stringify({ quantidadeEmbalagens: 0 }) }), params({ id }))
        expect(patch.status).toBe(200)
        expect(items.docs[0]).toMatchObject({ quantidade: 0, embalagem: "pacote", conteudoValor: 1, conteudoUnidade: "kg" })
        expect(((await patch.json()) as { data: unknown }).data).toMatchObject({ quantidade: 0, embalagem: "pacote", conteudoValor: 1, conteudoUnidade: "kg" })
        const negative = await itemRoute.PATCH(request(`/api/despensa/itens/${id}`, { method: "PATCH", body: JSON.stringify({ quantidadeEmbalagens: -1 }) }), params({ id }))
        expect(negative.status).toBe(400)
        const del = await itemRoute.DELETE(request(`/api/despensa/itens/${id}`, { method: "DELETE" }), params({ id }))
        expect(del.status).toBe(200)
        expect(deleteFile).toHaveBeenCalledWith(`despensa/${ana}/itens/x/f1.jpg`)
        expect(recordAudit.mock.calls.map((call) => (call as unknown as [{ acao: string }])[0].acao)).toEqual(["AJUSTAR_QUANTIDADE_DESPENSA", "REMOVER_ITEM_DESPENSA"])
        const packaging = { embalagem: "pacote", conteudoValor: 1, conteudoUnidade: "kg" }
        expect(recordAudit).toHaveBeenCalledWith(expect.objectContaining({ acao: "AJUSTAR_QUANTIDADE_DESPENSA", antes: { quantidade: 1, ...packaging }, depois: { quantidade: 0, ...packaging } }))
        expect(recordAudit).toHaveBeenCalledWith(expect.objectContaining({ acao: "REMOVER_ITEM_DESPENSA", antes: { quantidade: 0, ...packaging, fotos: 1 } }))
    })

    it("aba aberta antes da FOM-3 (payload antigo { quantidade }) é recusada e o saldo migrado não muda", async () => {
        // Item migrado: 96 g virou 1 unidade de 96 g. A aba antiga ajusta "para 90 g".
        const migrated = items.seed({ ...seed(ana, "Macarrão"), _id: undefined, quantidade: 1, embalagem: "unidade", conteudoValor: 96, conteudoUnidade: "g" })
        const id = String(migrated._id)
        for (const body of [{ quantidade: 90 }, { quantidade: 90, quantidadeEmbalagens: 90 }, {}]) {
            const response = await itemRoute.PATCH(request(`/api/despensa/itens/${id}`, { method: "PATCH", body: JSON.stringify(body) }), params({ id }))
            expect(response.status).toBe(409)
            expect(await response.json()).toMatchObject({ error: "A tela está desatualizada. Recarregue a página e ajuste a quantidade de novo.", code: "PANTRY_CLIENT_OUTDATED" })
        }
        expect(items.docs.find((doc) => String(doc._id) === id)).toMatchObject({ quantidade: 1, embalagem: "unidade", conteudoValor: 96, conteudoUnidade: "g", versao: 0 })
        expect(recordAudit).not.toHaveBeenCalled()
    })

    it("sem a permissão da despensa: 403", async () => {
        session = { userId: ana, permissions: [] }
        const response = await listRoute.GET(request("/api/despensa/itens"), params({}))
        expect(response.status).toBe(403)
    })

    it("fotos do item e do envio nunca ficam no cache do navegador", async () => {
        const own = seed(ana, "Arroz")
        const id = String(own._id)
        const item = await photoRoute.GET(request(`/api/despensa/itens/${id}/fotos/f1`), params({ id, fotoId: "f1" }))
        expect(item.status).toBe(200)
        expect(item.headers.get("Cache-Control")).toBe("private, no-store")
        submissions.seed({ userId: new Types.ObjectId(ana), status: "rascunho", fotos: [{ id: "e1", key: `despensa/${ana}/envios/s/e1.jpg`, tipo: "nota", mediaType: "image/jpeg", nome: "n" }], revisao: 0 })
        const envio = await submissionPhotoRoute.GET(request("/api/despensa/envio/fotos/e1"), params({ fotoId: "e1" }))
        expect(envio.status).toBe(200)
        expect(envio.headers.get("Cache-Control")).toBe("private, no-store")
    })

    it("o filtro de categoria acha as variantes de grafia que a opção representa", async () => {
        seed(ana, "Arroz", ["Grãos"])
        seed(ana, "Feijão", ["graos"])
        seed(ana, "Leite", ["Laticínios"])
        const options = await service.listPantryCategories(ana)
        expect(options).toEqual(["Grãos", "Laticínios"])
        const filtered = await service.listPantryItems(ana, { busca: "", categorias: ["Grãos"] })
        expect(filtered.map((item) => item.nome).sort()).toEqual(["Arroz", "Feijão"])
    })

    it("id inválido responde 404", async () => {
        await expect(service.adjustPantryQuantity(ana, "nao-e-id", { quantidadeEmbalagens: 1 })).rejects.toMatchObject({ status: 404 })
    })
})
