import { beforeEach, describe, expect, it, vi } from "vitest"
import { Types } from "mongoose"
import { memoryModel } from "../helpers/memory-model"
import { EMPTY_NUTRITION, type ReviewItem } from "@/features/despensa/schemas"

/**
 * Envio da Minha despensa: fotos (tipo e tamanho), leitura fora do HTTP com aviso em tempo real, leitura parada vira
 * erro, cancelar sem gravar e salvar com as regras de soma (fotos usadas passam para o item; as demais são apagadas).
 */

const items = memoryModel()
const submissions = memoryModel()
const tasks: (() => Promise<unknown>)[] = []
const storage = { uploadFile: vi.fn(async () => ({})), copyFile: vi.fn(async () => undefined), deleteFile: vi.fn(async () => undefined) }
const publishUserEvent = vi.fn(async () => undefined)
const recordAudit = vi.fn(async () => undefined)
const availability = vi.fn(async () => ({ available: true, reason: null as string | null }))
const readPantrySubmission = vi.fn()

vi.mock("@/lib/db", () => ({ dbConnect: vi.fn(async () => undefined) }))
vi.mock("@/lib/db/models/PantryItem", () => ({ PantryItem: items }))
vi.mock("@/lib/db/models/PantrySubmission", () => ({ PantrySubmission: submissions }))
vi.mock("@nandobfer/integracoes/storage-s3/server", () => storage)
vi.mock("@/lib/after-response", () => ({ runAfterResponse: (_label: string, task: () => Promise<unknown>) => void tasks.push(task) }))
vi.mock("@/lib/pusher/channels", () => ({ publishUserEvent }))
vi.mock("@/lib/audit/record", () => ({ recordAudit }))
vi.mock("@/features/despensa/server/agent-settings", () => ({
    loadPantryAgentSettings: async () => ({ settings: { enabled: true, provider: "gemini", model: "gemini-x", agent: null, variant: null, temperature: null, maxOutputTokens: null, fallbacks: [], instrucoes: "" }, isDefault: false }),
    pantryAgentAvailability: () => availability(),
}))
vi.mock("@/features/despensa/server/reader", () => ({ readPantrySubmission: (input: unknown) => readPantrySubmission(input) }))

const service = await import("@/features/despensa/server/submissions")

const userId = new Types.ObjectId().toHexString()
const photo = (name: string, type = "image/jpeg", size = 1024) => new File([new Uint8Array(size)], name, { type })
const runTasks = async () => {
    while (tasks.length) await tasks.shift()!()
}
const review = (overrides: Partial<ReviewItem> = {}): ReviewItem => ({
    chave: crypto.randomUUID(),
    nome: "Arroz",
    quantidade: 500,
    unidade: "g",
    categorias: [],
    marca: null,
    codigoBarras: null,
    nutricional: { ...EMPTY_NUTRITION },
    nutricionalExtra: [],
    fotos: [],
    foraDaNota: false,
    ...overrides,
})

describe("envio da Minha despensa", () => {
    beforeEach(() => {
        items.reset()
        submissions.reset()
        tasks.length = 0
        vi.clearAllMocks()
        availability.mockResolvedValue({ available: true, reason: null })
    })

    it("recusa foto de formato não aceito ou acima de 10 MB", async () => {
        await expect(service.addSubmissionPhoto(userId, photo("a.gif", "image/gif"), "embalagem")).rejects.toMatchObject({ status: 400, code: "PHOTO_INVALID_TYPE" })
        await expect(service.addSubmissionPhoto(userId, photo("a.jpg", "image/jpeg", 10 * 1024 * 1024 + 1), "embalagem")).rejects.toMatchObject({ status: 400, code: "PHOTO_TOO_LARGE" })
        expect(storage.uploadFile).not.toHaveBeenCalled()
    })

    it("aceita HEIC e guarda a foto no Storage na pasta do envio", async () => {
        const dto = await service.addSubmissionPhoto(userId, photo("a.heic", "image/heic"), "embalagem")
        expect(dto.fotos).toEqual([expect.objectContaining({ tipo: "embalagem", mediaType: "image/heic" })])
        expect(storage.uploadFile).toHaveBeenCalledWith(expect.stringMatching(new RegExp(`^despensa/${userId}/envios/.+\\.heic$`)), expect.any(Uint8Array), "image/heic")
    })

    it("sem agente configurado, a leitura é recusada com a mensagem da tela", async () => {
        availability.mockResolvedValue({ available: false, reason: "sem provedor" })
        await expect(service.startSubmissionReading(userId, "arroz")).rejects.toMatchObject({ status: 409, code: "PANTRY_AGENT_UNAVAILABLE", message: "O cadastro por IA ainda não foi configurado. Fale com o administrador." })
    })

    it("envio vazio não é lido", async () => {
        await expect(service.startSubmissionReading(userId, "  ")).rejects.toMatchObject({ code: "SUBMISSION_EMPTY" })
    })

    it("lê depois da resposta: processando → conferência, com aviso no canal da pessoa", async () => {
        readPantrySubmission.mockResolvedValue({ kind: "itens", itens: [review()] })
        const dto = await service.startSubmissionReading(userId, "comprei arroz")
        expect(dto.status).toBe("processando")
        expect(readPantrySubmission).not.toHaveBeenCalled()
        await runTasks()
        expect(readPantrySubmission).toHaveBeenCalledWith(expect.objectContaining({ userId, texto: "comprei arroz" }))
        const open = await service.getOpenSubmission(userId)
        expect(open).toMatchObject({ status: "conferencia", propostas: [expect.objectContaining({ nome: "Arroz" })] })
        expect(publishUserEvent).toHaveBeenCalledWith(userId, "despensa-envio-atualizado", { id: dto.id, status: "conferencia" })
    })

    it("nenhum item: volta ao rascunho com o aviso e mantém texto e fotos", async () => {
        await service.addSubmissionPhoto(userId, photo("a.jpg"), "embalagem")
        readPantrySubmission.mockResolvedValue({ kind: "vazio" })
        await service.startSubmissionReading(userId, "isso é um gato")
        await runTasks()
        expect(await service.getOpenSubmission(userId)).toMatchObject({ status: "rascunho", semItens: true, texto: "isso é um gato", fotos: [expect.anything()] })
    })

    it("falha de leitura vira erro e pode tentar de novo", async () => {
        readPantrySubmission.mockResolvedValue({ kind: "erro", motivo: "Resposta fora do formato" })
        await service.startSubmissionReading(userId, "arroz")
        await runTasks()
        expect(await service.getOpenSubmission(userId)).toMatchObject({ status: "erro", erro: "Não foi possível ler o envio.", texto: "arroz" })
        readPantrySubmission.mockResolvedValue({ kind: "itens", itens: [review()] })
        await service.startSubmissionReading(userId, "arroz")
        await runTasks()
        expect((await service.getOpenSubmission(userId))?.status).toBe("conferencia")
    })

    it("leitura parada há mais de 15 min vira erro", async () => {
        submissions.seed({ userId: new Types.ObjectId(userId), status: "processando", texto: "x", fotos: [], propostas: [], semItens: false, erro: null, processandoDesde: new Date("2026-12-09T10:00:00Z") })
        expect((await service.getOpenSubmission(userId, new Date("2026-12-09T10:10:00Z")))?.status).toBe("processando")
        expect((await service.getOpenSubmission(userId, new Date("2026-12-09T10:16:00Z")))?.status).toBe("erro")
    })

    it("cancelar apaga as fotos e não grava itens", async () => {
        await service.addSubmissionPhoto(userId, photo("a.jpg"), "nota")
        await service.addSubmissionPhoto(userId, photo("b.jpg"), "embalagem")
        await service.cancelSubmission(userId)
        expect(storage.deleteFile).toHaveBeenCalledTimes(2)
        expect(submissions.docs).toHaveLength(0)
        expect(items.docs).toHaveLength(0)
    })

    it("salvar soma ao existente, cria o novo, passa as fotos usadas ao item e apaga o envio com as demais fotos", async () => {
        const arroz = items.seed({ userId: new Types.ObjectId(userId), nome: "Arroz", nomeNormalizado: "arroz", quantidade: 5, unidade: "kg", categorias: ["Grãos"], marca: null, codigoBarras: null, nutricional: { ...EMPTY_NUTRITION }, nutricionalExtra: [], fotos: [] })
        await service.addSubmissionPhoto(userId, photo("nota.jpg"), "nota")
        await service.addSubmissionPhoto(userId, photo("arroz.jpg"), "embalagem")
        await service.addSubmissionPhoto(userId, photo("sobra.jpg"), "embalagem")
        const envio = submissions.docs[0]!
        const fotos = envio.fotos as { id: string; key: string; tipo: string }[]
        const [nota, embalagem, sobra] = fotos
        await submissions.updateOne({ _id: envio._id }, { $set: { status: "conferencia" } })

        const result = await service.saveSubmissionReview(userId, [review({ fotos: [embalagem!.id], marca: "Tio" }), review({ nome: "Leite", quantidade: 1, unidade: "l" })])

        expect(result).toEqual({ criados: 1, somados: 1 })
        const saved = items.docs.find((doc) => String(doc._id) === String(arroz._id))!
        expect(saved).toMatchObject({ quantidade: 5.5, unidade: "kg", marca: "Tio" })
        expect((saved.fotos as { key: string }[])[0]!.key).toMatch(new RegExp(`^despensa/${userId}/itens/${String(arroz._id)}/`))
        expect(storage.copyFile).toHaveBeenCalledWith(embalagem!.key, expect.stringContaining(`/itens/${String(arroz._id)}/`))
        expect(items.docs.find((doc) => doc.nome === "Leite")).toMatchObject({ quantidade: 1, unidade: "l", nomeNormalizado: "leite" })
        const deleted = storage.deleteFile.mock.calls.map((call) => (call as unknown[])[0])
        expect(deleted).toEqual(expect.arrayContaining([nota!.key, embalagem!.key, sobra!.key]))
        expect(submissions.docs).toHaveLength(0)
        expect(recordAudit).toHaveBeenCalledWith(expect.objectContaining({ acao: "SALVAR_DESPENSA", userId }))
    })

    it("salvar sem conferência aberta é recusado", async () => {
        await expect(service.saveSubmissionReview(userId, [review()])).rejects.toMatchObject({ status: 409 })
    })
})
