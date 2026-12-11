import { beforeEach, describe, expect, it, vi } from "vitest"
import { Types } from "mongoose"
import { NextRequest } from "next/server"
import { memoryModel } from "../helpers/memory-model"
import { memoryTransaction } from "../helpers/memory-transaction"
import { EMPTY_NUTRITION } from "@/features/despensa/schemas"

/**
 * Foto do item salvo pelo painel (FOM-11): a nova vira a capa e as anteriores ficam; remover apaga a foto pela lixeira
 * e a próxima vira a capa. Mesma triagem do envio, `versao` sobe e a auditoria só leva contagens.
 */

const items = memoryModel()
const trash = memoryModel()
const uploadFile = vi.fn<(...args: unknown[]) => Promise<undefined>>(async () => undefined)
const deleteFile = vi.fn<(...args: unknown[]) => Promise<undefined>>(async () => undefined)
const recordAudit = vi.fn(async () => undefined)
const ana = new Types.ObjectId().toHexString()
const bia = new Types.ObjectId().toHexString()
let permissions = ["pantry.use"]

vi.mock("@/lib/db", () => ({ dbConnect: vi.fn(async () => undefined) }))
vi.mock("@/lib/db/models/PantryItem", () => ({ PantryItem: items }))
vi.mock("@/lib/db/models/PantryStorageTrash", () => ({ PantryStorageTrash: trash }))
vi.mock("@/lib/db/transaction", () => ({ withTransaction: memoryTransaction(items, trash) }))
vi.mock("@nandobfer/integracoes/storage-s3/server", () => ({ uploadFile, deleteFile, getFileObject: async () => ({ body: null, contentLength: 0 }) }))
vi.mock("@/lib/audit/record", () => ({ recordAudit }))
vi.mock("@/features/legal/server/current", () => ({ isTermsAcceptancePending: async () => false }))
vi.mock("@/lib/auth/context", async (original) => {
    const actual = await original<typeof import("@/lib/auth/context")>()
    return {
        ...actual,
        requireAuth: async () => ({ userId: ana, user: { id: ana, nome: "x", email: "x@x", aceiteTermosVersao: 1 }, roles: [], effective: new Set(permissions) }),
    }
})

const service = await import("@/features/despensa/server/items")
const addRoute = await import("@/app/api/despensa/itens/[id]/fotos/route")
const photoRoute = await import("@/app/api/despensa/itens/[id]/fotos/[fotoId]/route")

const photo = (id: string, userId = ana) => ({ id, key: `despensa/${userId}/itens/x/${id}.jpg`, mediaType: "image/jpeg" })
const seed = (userId: string, fotos: ReturnType<typeof photo>[] = []) =>
    items.seed({ userId: new Types.ObjectId(userId), nome: "Arroz", nomeNormalizado: "arroz", quantidade: 1, embalagem: "pacote", conteudoValor: 1, conteudoUnidade: "kg", categorias: [], categoriasNormalizadas: [], versao: 2, marca: null, codigoBarras: null, nutricional: { ...EMPTY_NUTRITION }, nutricionalExtra: [], fotos })
const jpeg = (size = 10, type = "image/jpeg") => new File([new Uint8Array(size)], "foto.jpg", { type })
const params = <T>(value: T) => ({ params: Promise.resolve(value) })
const postPhoto = (id: string, file: File | null) => {
    const form = new FormData()
    if (file) form.append("foto", file)
    return addRoute.POST(new NextRequest(new URL(`/api/despensa/itens/${id}/fotos`, "http://localhost"), { method: "POST", body: form }), params({ id }))
}
const deletePhoto = (id: string, fotoId: string) => photoRoute.DELETE(new NextRequest(new URL(`/api/despensa/itens/${id}/fotos/${fotoId}`, "http://localhost"), { method: "DELETE" }), params({ id, fotoId }))

describe("foto do item salvo", () => {
    beforeEach(() => {
        items.reset()
        trash.reset()
        vi.clearAllMocks()
        // Um caso que troca a implementação do Storage e falha no meio não contamina os seguintes.
        uploadFile.mockReset().mockImplementation(async () => undefined)
        deleteFile.mockReset().mockImplementation(async () => undefined)
        permissions = ["pantry.use"]
    })

    it("o teto vale na escrita: o item completou 12 fotos durante o upload, a 13ª é recusada e apagada", async () => {
        const item = seed(ana, Array.from({ length: 11 }, (_, index) => photo(`f${index}`)))
        uploadFile.mockImplementationOnce(async () => {
            // Outra aba grava a 12ª enquanto esta sobe.
            items.docs[0]!.fotos = [...(items.docs[0]!.fotos as unknown[]), photo("outra-aba")]
            items.docs[0]!.versao = ((items.docs[0]!.versao as number | undefined) ?? 0) + 1
            return undefined
        })
        const response = await postPhoto(String(item._id), jpeg())
        expect(response.status).toBe(400)
        expect(await response.json()).toMatchObject({ code: "PHOTO_LIMIT" })
        expect(items.docs[0]!.fotos).toHaveLength(12)
        expect(deleteFile).toHaveBeenCalledTimes(1)
    })

    it("produto com 12 fotos recusa a 13ª (400 PHOTO_LIMIT) sem subir nada", async () => {
        const item = seed(ana, Array.from({ length: 12 }, (_, index) => photo(`f${index}`)))
        const response = await postPhoto(String(item._id), jpeg())
        expect(response.status).toBe(400)
        expect(await response.json()).toMatchObject({ code: "PHOTO_LIMIT" })
        expect(uploadFile).not.toHaveBeenCalled()
    })

    it("a foto nova vira a capa, as anteriores ficam, a versão sobe e a auditoria só leva contagens", async () => {
        const item = seed(ana, [photo("antiga")])
        const id = String(item._id)
        const response = await postPhoto(id, jpeg())
        expect(response.status).toBe(200)
        const body = (await response.json()) as { data: { fotos: { id: string; capa: boolean }[] } }
        expect(body.data.fotos).toHaveLength(2)
        expect(body.data.fotos[1]).toEqual({ id: "antiga", capa: false })
        expect(body.data.fotos[0]!.capa).toBe(true)
        const saved = items.docs[0] as unknown as { fotos: { id: string; key: string }[]; versao: number }
        expect(saved.fotos[0]!.id).toBe(body.data.fotos[0]!.id)
        expect(saved.fotos[0]!.key).toMatch(new RegExp(`^despensa/${ana}/itens/${id}/${body.data.fotos[0]!.id}-[0-9a-f]{8}\\.jpg$`))
        expect(saved.versao).toBe(3)
        expect(uploadFile).toHaveBeenCalledWith(saved.fotos[0]!.key, expect.any(Uint8Array), "image/jpeg")
        expect(recordAudit).toHaveBeenCalledWith({ userId: ana, entidade: "ItemDespensa", entidadeId: id, acao: "ADICIONAR_FOTO_DESPENSA", antes: { fotos: 1 }, depois: { fotos: 2 } })
        // A reserva da chave sai junto com a gravação: a rotina nunca apaga uma foto referenciada.
        expect(trash.docs).toHaveLength(0)
    })

    it("HEIC (que o navegador não mostra na capa) responde 400 sem enviar ao Storage", async () => {
        const id = String(seed(ana, [photo("capa")])._id)
        const response = await postPhoto(id, jpeg(10, "image/heic"))
        expect(response.status).toBe(400)
        expect(((await response.json()) as { error: string }).error).toBe("Formato não aceito para a foto do produto. Use JPG, PNG ou WEBP.")
        expect(uploadFile).not.toHaveBeenCalled()
        expect((items.docs[0] as unknown as { fotos: unknown[] }).fotos).toHaveLength(1)
    })

    it("banco falha depois do upload: a chave continua reservada na lixeira e a rotina só a apaga depois do prazo", async () => {
        const item = seed(ana, [photo("capa")])
        const now = new Date("2026-12-11T12:00:00Z")
        const write = vi.spyOn(items, "findOneAndUpdate").mockImplementationOnce(() => {
            throw new Error("Mongo fora")
        })
        await expect(service.addPantryItemPhoto(ana, String(item._id), jpeg(), now)).rejects.toThrow("Mongo fora")
        write.mockRestore()
        const key = (uploadFile.mock.calls[0] as unknown as [string])[0]
        expect(trash.docs.map((row) => row.key)).toEqual([key])
        expect(deleteFile).not.toHaveBeenCalled()
        expect((items.docs[0] as unknown as { fotos: unknown[] }).fotos).toHaveLength(1)
        const { flushPhotoDeletion } = await import("@/features/despensa/server/storage-trash")
        await flushPhotoDeletion(undefined, new Date(now.getTime() + service.ITEM_PHOTO_RESERVATION_MS - 1))
        expect(deleteFile).not.toHaveBeenCalled()
        await flushPhotoDeletion(undefined, new Date(now.getTime() + service.ITEM_PHOTO_RESERVATION_MS))
        expect(deleteFile).toHaveBeenCalledWith(key)
        expect(trash.docs).toHaveLength(0)
    })

    it("rotina x envio: a rotina reivindica a reserva vencida no meio do upload, apaga o objeto e a capa não é gravada (409)", async () => {
        const item = seed(ana, [photo("capa")])
        const now = new Date("2026-12-11T12:00:00Z")
        const { flushPhotoDeletion } = await import("@/features/despensa/server/storage-trash")
        // O upload passa do prazo: a rotina roda enquanto ele ainda não terminou.
        uploadFile.mockImplementationOnce(async () => {
            await flushPhotoDeletion(undefined, new Date(now.getTime() + service.ITEM_PHOTO_RESERVATION_MS))
        })
        await expect(service.addPantryItemPhoto(ana, String(item._id), jpeg(), now)).rejects.toMatchObject({ status: 409, code: "PHOTO_UPLOAD_EXPIRED" })
        const key = (uploadFile.mock.calls[0] as unknown as [string])[0]
        expect(deleteFile).toHaveBeenCalledWith(key)
        expect((items.docs[0] as unknown as { fotos: { id: string }[]; versao: number }).fotos.map((foto) => foto.id)).toEqual(["capa"])
        expect((items.docs[0] as unknown as { versao: number }).versao).toBe(2)
        expect(trash.docs).toHaveLength(0)
        expect(recordAudit).not.toHaveBeenCalled()
    })

    it("rotina x envio: a rotina que leu a reserva antes da gravação não apaga a capa gravada depois", async () => {
        const item = seed(ana)
        const now = new Date("2026-12-11T12:00:00Z")
        let stale: Record<string, unknown> | undefined
        uploadFile.mockImplementationOnce(async () => {
            stale = { ...trash.docs[0]! }
        })
        const result = await service.addPantryItemPhoto(ana, String(item._id), jpeg(), now)
        expect(result.fotos).toHaveLength(1)
        // A rotina usa a cópia que leu antes da gravação (reserva vencida): a reivindicação falha e nada é apagado.
        vi.spyOn(trash, "find").mockReturnValueOnce({ lean: async () => [stale], sort: () => ({ lean: async () => [stale] }) } as unknown as ReturnType<typeof trash.find>)
        const { flushPhotoDeletion } = await import("@/features/despensa/server/storage-trash")
        const summary = await flushPhotoDeletion(undefined, new Date(now.getTime() + service.ITEM_PHOTO_RESERVATION_MS))
        expect(summary).toEqual({ apagadas: 0, pendentes: 0 })
        expect(deleteFile).not.toHaveBeenCalled()
    })

    it("rotina que reivindicou a reserva mas o Storage falhou: a linha fica para a próxima tentativa", async () => {
        const item = seed(ana)
        const now = new Date("2026-12-11T12:00:00Z")
        const { flushPhotoDeletion } = await import("@/features/despensa/server/storage-trash")
        const later = new Date(now.getTime() + service.ITEM_PHOTO_RESERVATION_MS)
        uploadFile.mockImplementationOnce(async () => {
            // O Storage continua fora também na tentativa feita logo depois do 409.
            deleteFile.mockRejectedValue(new Error("MinIO fora"))
            await flushPhotoDeletion(undefined, later)
        })
        await expect(service.addPantryItemPhoto(ana, String(item._id), jpeg(), now)).rejects.toMatchObject({ status: 409 })
        expect(trash.docs.length).toBeGreaterThan(0)
        deleteFile.mockImplementation(async () => undefined)
        expect((await flushPhotoDeletion(undefined, later)).pendentes).toBe(0)
        expect(trash.docs).toHaveLength(0)
    })

    it("rotina apaga a chave ANTES de o upload criar o objeto: o 409 registra a chave de novo e o objeto criado depois é apagado", async () => {
        const item = seed(ana)
        const now = new Date("2026-12-11T12:00:00Z")
        const { flushPhotoDeletion } = await import("@/features/despensa/server/storage-trash")
        // Storage simulado: o objeto só passa a existir quando o PUT termina, depois de a rotina terminar.
        const stored = new Set<string>()
        deleteFile.mockImplementation(async (...args: unknown[]) => void stored.delete(String(args[0])))
        uploadFile.mockImplementationOnce(async (...args: unknown[]) => {
            const key = String(args[0])
            await flushPhotoDeletion(undefined, new Date(now.getTime() + service.ITEM_PHOTO_RESERVATION_MS))
            expect(trash.docs).toHaveLength(0)
            stored.add(key)
        })
        await expect(service.addPantryItemPhoto(ana, String(item._id), jpeg(), now)).rejects.toMatchObject({ code: "PHOTO_UPLOAD_EXPIRED" })
        expect(stored.size).toBe(0)
        expect(trash.docs).toHaveLength(0)
        deleteFile.mockImplementation(async () => undefined)
    })

    it("limpeza antiga pausada entre o Storage e o Mongo não tira o novo registro do upload expirado", async () => {
        const item = seed(ana)
        const now = new Date("2026-12-11T12:00:00Z")
        const later = new Date(now.getTime() + service.ITEM_PHOTO_RESERVATION_MS)
        const { flushPhotoDeletion } = await import("@/features/despensa/server/storage-trash")
        const stored = new Set<string>()
        let deleted = () => undefined as void
        const deletedSignal = new Promise<void>((resolve) => (deleted = resolve))
        let resume = () => undefined as void
        const paused = new Promise<void>((resolve) => (resume = resolve))
        let failing = true
        let calls = 0
        deleteFile.mockImplementation(async (...args: unknown[]) => {
            calls += 1
            const key = String(args[0])
            if (calls === 1) {
                // Rotina antiga: o Storage confirma a exclusão e ela pausa antes da baixa no Mongo.
                stored.delete(key)
                deleted()
                await paused
                return undefined
            }
            if (failing) throw new Error("MinIO fora")
            stored.delete(key)
            return undefined
        })
        let oldCleanup: Promise<unknown> | undefined
        uploadFile.mockImplementationOnce(async (...args: unknown[]) => {
            oldCleanup = flushPhotoDeletion(undefined, later)
            await deletedSignal
            // O PUT termina depois da exclusão: o objeto passa a existir.
            stored.add(String(args[0]))
            return undefined
        })
        // O envio perde a reserva, registra a chave de novo e a exclusão imediata falha.
        await expect(service.addPantryItemPhoto(ana, String(item._id), jpeg(), now)).rejects.toMatchObject({ code: "PHOTO_UPLOAD_EXPIRED" })
        resume()
        await oldCleanup
        expect(stored.size).toBe(1)
        expect(trash.docs.length).toBeGreaterThan(0)
        failing = false
        await flushPhotoDeletion(undefined, later)
        expect(stored.size).toBe(0)
        expect(trash.docs).toHaveLength(0)
        deleteFile.mockImplementation(async () => undefined)
    })

    it("falha no envio ao Storage: nada fica no item nem na lixeira", async () => {
        const item = seed(ana)
        uploadFile.mockImplementationOnce(async () => {
            throw new Error("MinIO fora")
        })
        await expect(service.addPantryItemPhoto(ana, String(item._id), jpeg())).rejects.toThrow("MinIO fora")
        expect((items.docs[0] as unknown as { fotos: unknown[] }).fotos).toEqual([])
        expect(trash.docs).toHaveLength(0)
    })

    it("item sem foto recebe a primeira", async () => {
        const item = seed(ana)
        const result = await service.addPantryItemPhoto(ana, String(item._id), jpeg())
        expect(result.fotos).toHaveLength(1)
    })

    it("tipo não aceito, arquivo grande demais ou sem foto respondem 400 sem enviar ao Storage", async () => {
        const id = String(seed(ana)._id)
        expect((await postPhoto(id, jpeg(10, "application/pdf"))).status).toBe(400)
        expect((await postPhoto(id, jpeg(10 * 1024 * 1024 + 1))).status).toBe(400)
        expect((await postPhoto(id, null)).status).toBe(400)
        expect(uploadFile).not.toHaveBeenCalled()
        expect((items.docs[0] as unknown as { fotos: unknown[] }).fotos).toEqual([])
    })

    it("item removido entre o envio ao Storage e a gravação: a foto vai para a lixeira e responde 404", async () => {
        const item = seed(ana)
        uploadFile.mockImplementationOnce(async () => {
            items.reset()
        })
        await expect(service.addPantryItemPhoto(ana, String(item._id), jpeg())).rejects.toMatchObject({ status: 404 })
        expect(deleteFile).toHaveBeenCalledTimes(1)
        expect(trash.docs).toHaveLength(0)
        expect(recordAudit).not.toHaveBeenCalled()
    })

    it("remover tira a foto pela lixeira, sobe a versão, audita e a próxima vira a capa", async () => {
        const item = seed(ana, [photo("capa"), photo("outra")])
        const id = String(item._id)
        const response = await deletePhoto(id, "capa")
        expect(response.status).toBe(200)
        expect(((await response.json()) as { data: { fotos: unknown[] } }).data.fotos).toEqual([{ id: "outra", capa: true }])
        expect(deleteFile).toHaveBeenCalledWith(`despensa/${ana}/itens/x/capa.jpg`)
        expect((items.docs[0] as unknown as { versao: number }).versao).toBe(3)
        expect(recordAudit).toHaveBeenCalledWith(expect.objectContaining({ acao: "REMOVER_FOTO_DESPENSA", antes: { fotos: 2 }, depois: { fotos: 1 } }))
    })

    it("remover a única foto deixa o item sem foto", async () => {
        const item = seed(ana, [photo("capa")])
        const result = await service.removePantryItemPhoto(ana, String(item._id), "capa")
        expect(result.fotos).toEqual([])
    })

    it("foto que não está no item responde 404 PHOTO_NOT_FOUND sem mudar nada", async () => {
        const item = seed(ana, [photo("capa")])
        const response = await deletePhoto(String(item._id), "sumiu")
        expect(response.status).toBe(404)
        expect(((await response.json()) as { code: string }).code).toBe("PHOTO_NOT_FOUND")
        expect((items.docs[0] as unknown as { versao: number }).versao).toBe(2)
        expect(deleteFile).not.toHaveBeenCalled()
        expect(trash.docs).toHaveLength(0)
    })

    it("item de outra pessoa: enviar e remover respondem 404 sem tocar em nada", async () => {
        const other = seed(bia, [photo("capa", bia)])
        const id = String(other._id)
        expect((await postPhoto(id, jpeg())).status).toBe(404)
        expect((await deletePhoto(id, "capa")).status).toBe(404)
        expect(uploadFile).not.toHaveBeenCalled()
        expect(deleteFile).not.toHaveBeenCalled()
        expect((items.docs[0] as unknown as { fotos: unknown[] }).fotos).toHaveLength(1)
    })

    it("sem a permissão pantry.use, as duas rotas respondem 403", async () => {
        permissions = []
        const id = String(seed(ana, [photo("capa")])._id)
        expect((await postPhoto(id, jpeg())).status).toBe(403)
        expect((await deletePhoto(id, "capa")).status).toBe(403)
    })
})
