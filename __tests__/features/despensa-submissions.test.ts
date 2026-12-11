import { beforeEach, describe, expect, it, vi } from "vitest"
import { Types } from "mongoose"
import { memoryModel } from "../helpers/memory-model"
import { memoryTransaction } from "../helpers/memory-transaction"
import { EMPTY_NUTRITION, type ReviewItem } from "@/features/despensa/schemas"

/**
 * Envio da Minha despensa: fotos (tipo, tamanho e o rascunho a que pertencem), leitura fora do HTTP com aviso em tempo
 * real e por tentativa, leitura parada vira erro, cancelar e salvar só sobre a conferência mostrada, salvar em
 * transação (falha no meio não soma em dobro), conflito com ajuste concorrente e a fila de exclusão de fotos. FOM-10: um
 * tipo de foto por envio, códigos lidos no aparelho e o "Adicionar produto" que grava direto no produto já cadastrado.
 */

// O índice único parcial do banco: o mesmo código de barras uma vez por pessoa (só quando o código existe).
const items = memoryModel({ unique: [(doc) => (typeof doc.codigoBarras === "string" ? `${String(doc.userId)}:${doc.codigoBarras}` : null)] })
const submissions = memoryModel()
const trash = memoryModel()
const receipts = memoryModel()
const tasks: (() => Promise<unknown>)[] = []
const storage = { uploadFile: vi.fn(async () => ({})), copyFile: vi.fn<(from: string, to: string) => Promise<undefined>>(async () => undefined), deleteFile: vi.fn<(key: string) => Promise<undefined>>(async () => undefined) }
const publishUserEvent = vi.fn(async () => undefined)
const recordAudit = vi.fn(async () => undefined)
const availability = vi.fn(async () => ({ available: true, reason: null as string | null }))
const readPantrySubmission = vi.fn()

vi.mock("@/lib/db", () => ({ dbConnect: vi.fn(async () => undefined) }))
vi.mock("@/lib/db/transaction", () => ({ withTransaction: memoryTransaction(items, submissions, trash, receipts) }))
vi.mock("@/lib/db/models/PantryItem", () => ({ PantryItem: items }))
vi.mock("@/lib/db/models/PantrySubmission", () => ({ PantrySubmission: submissions }))
vi.mock("@/lib/db/models/PantryStorageTrash", () => ({ PantryStorageTrash: trash }))
vi.mock("@/lib/db/models/PantrySaveReceipt", () => ({ PantrySaveReceipt: receipts }))
vi.mock("@nandobfer/integracoes/storage-s3/server", () => storage)
vi.mock("@/lib/after-response", () => ({ runAfterResponse: (_label: string, task: () => Promise<unknown>) => void tasks.push(task) }))
vi.mock("@/lib/pusher/channels", () => ({ publishUserEvent }))
vi.mock("@/lib/audit/record", () => ({ recordAudit }))
vi.mock("@/features/despensa/server/agent-settings", () => ({
    loadPantryAgentSettings: async () => ({ settings: { enabled: true, provider: "gemini", model: "gemini-x", agent: null, variant: null, temperature: null, maxOutputTokens: null, fallbacks: [], instrucoes: "" }, isDefault: false }),
    pantryAgentAvailability: () => availability(),
}))
vi.mock("@/features/despensa/server/reader", () => ({ readPantrySubmission: (input: unknown) => readPantrySubmission(input) }))

// O índice único parcial do banco: um envio aberto por pessoa (a inserção de um segundo dá E11000).
const seedSubmission = submissions.create
submissions.create = async (doc: Record<string, unknown>) => {
    if (submissions.docs.some((row) => String(row.userId) === String(doc.userId))) throw Object.assign(new Error("E11000 duplicate key"), { code: 11000 })
    return seedSubmission(doc)
}

const service = await import("@/features/despensa/server/submissions")
const { getSaveReceipt } = await import("@/features/despensa/server/product-save")
const { cleanupPantrySubmissions } = await import("@/features/despensa/server/cleanup")

type Find = typeof items.find

const userId = new Types.ObjectId().toHexString()
const photo = (name: string, type = "image/jpeg", size = 1024) => new File([new Uint8Array(size)], name, { type })
const runTasks = async () => {
    while (tasks.length) await tasks.shift()!()
}
const review = (overrides: Partial<ReviewItem> = {}): ReviewItem => ({
    chave: crypto.randomUUID(),
    nome: "Arroz",
    quantidade: 1,
    embalagem: "pacote",
    conteudoValor: 5,
    conteudoUnidade: "kg",
    categorias: [],
    marca: null,
    codigoBarras: null,
    nutricional: { ...EMPTY_NUTRITION },
    nutricionalExtra: [],
    fotos: [],
    foraDaNota: false,
    validade: null,
    ...overrides,
})
const seedItem = (overrides: Record<string, unknown> = {}) =>
    items.seed({ userId: new Types.ObjectId(userId), nome: "Arroz", nomeNormalizado: "arroz", quantidade: 2, embalagem: "pacote", conteudoValor: 5, conteudoUnidade: "kg", categorias: [], categoriasNormalizadas: [], marca: null, codigoBarras: null, nutricional: { ...EMPTY_NUTRITION }, nutricionalExtra: [], fotos: [], versao: 0, ...overrides })

/** O envio que a tela mostraria agora (o aberto, com a revisão atual), ou `null` sem envio. */
const shownRef = () => {
    const doc = submissions.docs[0]
    return doc ? { id: String(doc._id), revisao: (doc.revisao as number | undefined) ?? 0 } : null
}

/** Abre uma conferência com estas propostas (a revisão vem do envio). */
async function openReview(propostas: ReviewItem[], texto = "comprei") {
    readPantrySubmission.mockResolvedValueOnce({ kind: "itens", itens: propostas })
    await service.startSubmissionReading(userId, texto, shownRef())
    await runTasks()
    const open = (await service.getOpenSubmission(userId))!
    expect(open.status).toBe("conferencia")
    return open
}

describe("envio da Minha despensa", () => {
    beforeEach(() => {
        items.reset()
        submissions.reset()
        trash.reset()
        receipts.reset()
        tasks.length = 0
        vi.clearAllMocks()
        readPantrySubmission.mockReset()
        storage.uploadFile.mockImplementation(async () => ({}))
        storage.copyFile.mockImplementation(async () => undefined)
        storage.deleteFile.mockImplementation(async () => undefined)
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

    it("foto da fila de um rascunho já descartado não recria o envio", async () => {
        const first = await service.addSubmissionPhoto(userId, photo("a.jpg"), "embalagem")
        await service.cancelSubmission(userId, { id: first.id, revisao: first.revisao })
        await expect(service.addSubmissionPhoto(userId, photo("b.jpg"), "embalagem", first.id)).rejects.toMatchObject({ status: 409, code: "SUBMISSION_CHANGED" })
        expect(submissions.docs).toHaveLength(0)
        expect(storage.uploadFile).toHaveBeenCalledTimes(1)
    })

    it("sem agente configurado, a leitura é recusada com a mensagem da tela", async () => {
        availability.mockResolvedValue({ available: false, reason: "sem provedor" })
        await expect(service.startSubmissionReading(userId, "arroz", shownRef())).rejects.toMatchObject({ status: 409, code: "PANTRY_AGENT_UNAVAILABLE", message: "O cadastro por IA ainda não foi configurado. Fale com o administrador." })
    })

    it("corrente indisponível entre o 202 e o início da leitura: erro recuperável, sem chamar a IA", async () => {
        const dto = await service.startSubmissionReading(userId, "arroz", shownRef())
        // A reserva passou a ser sabidamente sem imagem depois do 202.
        availability.mockResolvedValue({ available: false, reason: "O modelo texto não lê imagens." })
        await runTasks()
        expect(readPantrySubmission).not.toHaveBeenCalled()
        expect(await service.getOpenSubmission(userId)).toMatchObject({ status: "erro", erro: "Não foi possível ler o envio.", texto: "arroz" })
        expect(publishUserEvent).toHaveBeenCalledWith(userId, "despensa-envio-atualizado", { id: dto.id, status: "erro" })
    })

    it("aba com o envio antigo (A descartado, B aberto em outra aba) não lê nem altera B", async () => {
        const a = await service.addSubmissionPhoto(userId, photo("a.jpg"), "embalagem")
        await service.cancelSubmission(userId, { id: a.id, revisao: a.revisao })
        const b = await service.addSubmissionPhoto(userId, photo("b.jpg"), "nota")
        const before = { ...submissions.docs[0]! }
        // A primeira aba ainda mostra A.
        await expect(service.startSubmissionReading(userId, "texto para A", { id: a.id, revisao: a.revisao })).rejects.toMatchObject({ status: 409, code: "SUBMISSION_CHANGED" })
        // Tela sem envio também não assume o B que já existe.
        await expect(service.startSubmissionReading(userId, "texto", null)).rejects.toMatchObject({ status: 409 })
        // Revisão antiga de B também não.
        await expect(service.startSubmissionReading(userId, "texto", { id: b.id, revisao: b.revisao - 1 })).rejects.toMatchObject({ status: 409 })
        expect(submissions.docs[0]).toMatchObject({ status: before.status, texto: before.texto, revisao: before.revisao })
        expect(tasks).toHaveLength(0)
        expect(readPantrySubmission).not.toHaveBeenCalled()
    })

    it("tela sem envio não assume o rascunho vazio (revisão 0) aberto em outra aba", async () => {
        const draft = await service.openSubmissionDraft(userId)
        expect(draft.revisao).toBe(0)
        await expect(service.startSubmissionReading(userId, "texto da aba A", null)).rejects.toMatchObject({ status: 409, code: "SUBMISSION_CHANGED" })
        expect(submissions.docs).toHaveLength(1)
        expect(submissions.docs[0]).toMatchObject({ status: "rascunho", texto: "", revisao: 0 })
        expect(tasks).toHaveLength(0)
        // O upload da outra aba continua valendo para o rascunho dela.
        await expect(service.addSubmissionPhoto(userId, photo("b.jpg"), "embalagem", draft.id)).resolves.toMatchObject({ id: draft.id })
    })

    it("tela sem envio com um envio já com fotos: 409 sem tocar no registro (nem no updatedAt)", async () => {
        await service.addSubmissionPhoto(userId, photo("b.jpg"), "nota")
        const updatedAt = new Date("2026-12-01T10:00:00Z")
        submissions.docs[0]!.updatedAt = updatedAt
        const before = structuredClone({ ...submissions.docs[0]!, _id: String(submissions.docs[0]!._id), userId: String(submissions.docs[0]!.userId) })
        const writes = vi.spyOn(submissions, "findOneAndUpdate")
        await expect(service.startSubmissionReading(userId, "texto", null)).rejects.toMatchObject({ status: 409 })
        expect(writes).not.toHaveBeenCalled()
        writes.mockRestore()
        expect(submissions.docs[0]!.updatedAt).toBe(updatedAt)
        expect({ ...submissions.docs[0]!, _id: String(submissions.docs[0]!._id), userId: String(submissions.docs[0]!.userId) }).toEqual(before)
    })

    it("tela sem envio e nenhum envio aberto: cria um novo e lê", async () => {
        readPantrySubmission.mockResolvedValue({ kind: "itens", itens: [review()] })
        const dto = await service.startSubmissionReading(userId, "comprei arroz", null)
        expect(dto).toMatchObject({ status: "processando", texto: "comprei arroz" })
        expect(submissions.docs).toHaveLength(1)
    })

    it("envio vazio não é lido", async () => {
        await expect(service.startSubmissionReading(userId, "  ", shownRef())).rejects.toMatchObject({ code: "SUBMISSION_EMPTY" })
    })

    it("lê depois da resposta: processando → conferência, com aviso no canal da pessoa", async () => {
        readPantrySubmission.mockResolvedValue({ kind: "itens", itens: [review()] })
        const dto = await service.startSubmissionReading(userId, "comprei arroz", shownRef())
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
        await service.startSubmissionReading(userId, "isso é um gato", shownRef())
        await runTasks()
        expect(await service.getOpenSubmission(userId)).toMatchObject({ status: "rascunho", semItens: true, texto: "isso é um gato", fotos: [expect.anything()] })
    })

    it("falha de leitura vira erro e pode tentar de novo", async () => {
        readPantrySubmission.mockResolvedValue({ kind: "erro", motivo: "Resposta fora do formato" })
        await service.startSubmissionReading(userId, "arroz", shownRef())
        await runTasks()
        expect(await service.getOpenSubmission(userId)).toMatchObject({ status: "erro", erro: "Não foi possível ler o envio.", texto: "arroz" })
        readPantrySubmission.mockResolvedValue({ kind: "itens", itens: [review()] })
        await service.startSubmissionReading(userId, "arroz", shownRef())
        await runTasks()
        expect((await service.getOpenSubmission(userId))?.status).toBe("conferencia")
    })

    it("leitura parada há mais de 15 min vira erro", async () => {
        submissions.seed({ userId: new Types.ObjectId(userId), status: "processando", texto: "x", fotos: [], propostas: [], semItens: false, erro: null, processandoDesde: new Date("2026-12-09T10:00:00Z"), revisao: 1, tentativa: "t1" })
        expect((await service.getOpenSubmission(userId, new Date("2026-12-09T10:10:00Z")))?.status).toBe("processando")
        expect((await service.getOpenSubmission(userId, new Date("2026-12-09T10:16:00Z")))?.status).toBe("erro")
    })

    it("a leitura expirada que já estava no provedor e termina depois da nova tentativa não grava nada", async () => {
        let releaseOld: () => void = () => undefined
        const oldAnswer = new Promise<void>((resolve) => {
            releaseOld = resolve
        })
        readPantrySubmission.mockImplementation(async (input: { texto: string }) => {
            if (input.texto === "texto velho") await oldAnswer
            return { kind: "itens", itens: [review({ nome: input.texto === "texto velho" ? "Antigo" : "Novo" })] }
        })
        await service.startSubmissionReading(userId, "texto velho", shownRef(), new Date("2026-12-09T10:00:00Z"))
        // A leitura antiga passa da consulta inicial e fica esperando o provedor.
        const old = tasks.shift()!()
        await vi.waitFor(() => expect(readPantrySubmission).toHaveBeenCalledTimes(1))
        // Expira, a pessoa corrige o texto e tenta de novo; só então a resposta antiga chega.
        expect((await service.getOpenSubmission(userId, new Date("2026-12-09T10:20:00Z")))?.status).toBe("erro")
        await service.startSubmissionReading(userId, "texto novo", shownRef(), new Date("2026-12-09T10:21:00Z"))
        const before = submissions.docs[0]!.revisao
        releaseOld()
        await old
        expect((await service.getOpenSubmission(userId, new Date("2026-12-09T10:22:00Z")))).toMatchObject({ status: "processando", texto: "texto novo", propostas: [] })
        expect(submissions.docs[0]!.revisao).toBe(before)
        expect(publishUserEvent).not.toHaveBeenCalled()
        await runTasks()
        const open = await service.getOpenSubmission(userId, new Date("2026-12-09T10:23:00Z"))
        expect(open).toMatchObject({ status: "conferencia", texto: "texto novo", propostas: [expect.objectContaining({ nome: "Novo" })] })
    })

    it("cancelar apaga o envio e as fotos; nada é gravado", async () => {
        await service.addSubmissionPhoto(userId, photo("a.jpg"), "embalagem")
        const dto = await service.addSubmissionPhoto(userId, photo("b.jpg"), "embalagem")
        await service.cancelSubmission(userId, { id: dto.id, revisao: dto.revisao })
        expect(storage.deleteFile).toHaveBeenCalledTimes(2)
        expect(submissions.docs).toHaveLength(0)
        expect(items.docs).toHaveLength(0)
        expect(trash.docs).toHaveLength(0)
    })

    it("Storage fora do ar: a foto fica registrada e a rotina apaga depois", async () => {
        const dto = await service.addSubmissionPhoto(userId, photo("nota.jpg"), "nota")
        storage.deleteFile.mockRejectedValueOnce(new Error("MinIO fora"))
        await service.cancelSubmission(userId, { id: dto.id, revisao: dto.revisao })
        expect(submissions.docs).toHaveLength(0)
        expect(trash.docs.map((row) => row.key)).toEqual([expect.stringContaining("/envios/")])
        const result = await cleanupPantrySubmissions()
        expect(result).toMatchObject({ fotosApagadas: 1, fotosPendentes: 0 })
        expect(trash.docs).toHaveLength(0)
    })

    it("aba antiga não cancela nem salva outro envio (nem outra revisão)", async () => {
        const a = await openReview([review()])
        await service.cancelSubmission(userId, { id: a.id, revisao: a.revisao })
        const b = await openReview([review({ nome: "Feijão" })])
        // A aba antiga ainda mostra A.
        await expect(service.cancelSubmission(userId, { id: a.id, revisao: a.revisao })).rejects.toMatchObject({ status: 409, code: "SUBMISSION_CHANGED" })
        await expect(service.saveSubmissionReview(userId, { id: a.id, revisao: a.revisao, itens: a.propostas })).rejects.toMatchObject({ status: 409 })
        await expect(service.cancelSubmission(userId, { id: b.id, revisao: b.revisao - 1 })).rejects.toMatchObject({ status: 409 })
        expect(submissions.docs).toHaveLength(1)
        expect(items.docs).toHaveLength(0)
    })

    it("produto antigo acima do teto (13 fotos, capa na última): somar pela conferência sem foto nova mantém todas e a capa", async () => {
        const fotos = Array.from({ length: 13 }, (_, index) => ({ id: `f${index}`, key: `despensa/x/itens/i/f${index}.jpg`, mediaType: "image/jpeg", capa: index === 12 }))
        const arroz = seedItem({ fotos })
        const open = await openReview([review()])
        const result = await service.saveSubmissionReview(userId, { id: open.id, revisao: open.revisao, itens: open.propostas })
        expect(result).toMatchObject({ somados: 1, fotosDescartadas: 0 })
        const saved = items.docs.find((doc) => String(doc._id) === String(arroz._id))!
        expect(saved).toMatchObject({ quantidade: 3 })
        expect((saved.fotos as { id: string; capa: boolean }[]).map((foto) => `${foto.id}${foto.capa ? "*" : ""}`)).toEqual([...fotos.slice(0, 12).map((foto) => foto.id), "f12*"])
        expect(storage.deleteFile).not.toHaveBeenCalledWith(expect.stringContaining("/itens/i/"))
    })

    it("salvar (texto) soma ao existente, cria o novo e apaga o envio", async () => {
        const arroz = seedItem({ categorias: ["Grãos"], categoriasNormalizadas: ["graos"] })
        const open = await openReview([review({ marca: "Tio", categorias: ["graos", "Básicos"] }), review({ nome: "Leite", quantidade: 1, embalagem: "caixa", conteudoValor: 1, conteudoUnidade: "l" })])

        const result = await service.saveSubmissionReview(userId, { id: open.id, revisao: open.revisao, itens: open.propostas })

        expect(result).toEqual({ criados: 1, somados: 1, fotosDescartadas: 0 })
        const saved = items.docs.find((doc) => String(doc._id) === String(arroz._id))!
        expect(saved).toMatchObject({ quantidade: 3, embalagem: "pacote", conteudoValor: 5, conteudoUnidade: "kg", marca: "Tio", categorias: ["Grãos", "Básicos"], categoriasNormalizadas: ["graos", "basicos"], versao: 1 })
        expect(items.docs.find((doc) => doc.nome === "Leite")).toMatchObject({ quantidade: 1, embalagem: "caixa", conteudoValor: 1, conteudoUnidade: "l", nomeNormalizado: "leite" })
        expect(submissions.docs).toHaveLength(0)
        expect(recordAudit).toHaveBeenCalledWith(expect.objectContaining({ acao: "SALVAR_DESPENSA", userId }))
    })

    it("produto novo (sem código): conferência de 1 item com todas as fotos, copiadas para o item com a capa; o envio e as fotos dele saem", async () => {
        await service.addSubmissionPhoto(userId, photo("frente.jpg"), "embalagem")
        await service.addSubmissionPhoto(userId, photo("verso.jpg"), "embalagem")
        const [frente, verso] = submissions.docs[0]!.fotos as { id: string; key: string }[]
        // A IA devolveu dois itens (as duas faces): viram um produto só, com as duas fotos (a que ela apontou primeiro).
        const open = await openReview([review({ nome: "Granola", fotos: [verso!.id] }), review({ nome: "", marca: "Mãe Terra" })])
        expect(open.modo).toBe("produto")
        expect(open.propostas).toHaveLength(1)
        expect(open.propostas[0]).toMatchObject({ nome: "Granola", marca: "Mãe Terra", fotos: [verso!.id, frente!.id] })

        const result = await service.saveSubmissionReview(userId, { id: open.id, revisao: open.revisao, itens: open.propostas })

        expect(result).toEqual({ criados: 1, somados: 0, fotosDescartadas: 0 })
        const created = items.docs[0]!
        const fotos = created.fotos as { id: string; key: string; capa: boolean }[]
        expect(fotos.map((foto) => [foto.id, foto.capa])).toEqual([
            [verso!.id, true],
            [frente!.id, false],
        ])
        expect(fotos[0]!.key).toMatch(new RegExp(`^despensa/${userId}/itens/${String(created._id)}/`))
        const deleted = storage.deleteFile.mock.calls.map((call) => call[0])
        expect(deleted).toEqual(expect.arrayContaining([frente!.key, verso!.key]))
        expect(submissions.docs).toHaveLength(0)
        expect(trash.docs).toHaveLength(0)
    })

    it("falha depois da primeira escrita não grava nada; tentar de novo soma uma vez só", async () => {
        seedItem()
        const open = await openReview([review(), review({ nome: "Feijão", quantidade: 1 })])
        // Dentro da transação o arroz já foi somado quando a criação do feijão falha.
        const insertMany = items.insertMany
        items.insertMany = async () => {
            throw new Error("Mongo caiu no meio")
        }
        await expect(service.saveSubmissionReview(userId, { id: open.id, revisao: open.revisao, itens: open.propostas })).rejects.toThrow("Mongo caiu no meio")
        items.insertMany = insertMany
        expect(items.docs).toHaveLength(1)
        expect(items.docs[0]).toMatchObject({ quantidade: 2, versao: 0 })
        expect((await service.getOpenSubmission(userId))?.status).toBe("conferencia")

        await service.saveSubmissionReview(userId, { id: open.id, revisao: open.revisao, itens: open.propostas })
        expect(items.docs.find((doc) => doc.nome === "Arroz")).toMatchObject({ quantidade: 3 })
        expect(items.docs.filter((doc) => doc.nome === "Feijão")).toHaveLength(1)
    })

    it("ajuste confirmado no meio do salvamento não é sobrescrito: a soma é refeita sobre ele", async () => {
        const arroz = seedItem()
        const open = await openReview([review({ quantidade: 1 })])
        const find: Find = items.find
        let first = true
        // O ajuste para 2 kg é confirmado logo depois de o salvamento ler 5 kg (antes de ele gravar).
        items.find = (...args: Parameters<Find>) => {
            const query = find(...args)
            if (!first) return query
            first = false
            return {
                ...query,
                lean: async () => {
                    const rows = await query.lean()
                    await items.updateOne({ _id: arroz._id }, { $set: { quantidade: 2 }, $inc: { versao: 1 } })
                    return rows
                },
            }
        }
        const result = await service.saveSubmissionReview(userId, { id: open.id, revisao: open.revisao, itens: open.propostas })
        items.find = find
        expect(result).toEqual({ criados: 0, somados: 1, fotosDescartadas: 0 })
        expect(items.docs[0]).toMatchObject({ quantidade: 3, versao: 2 })
    })

    it("grava embalagens × conteúdo sem achatar: 2 caixas de 1 kg e 1 caixa de 20 mg", async () => {
        const open = await openReview([review({ nome: "Açúcar", quantidade: 2, embalagem: "caixa", conteudoValor: 1 }), review({ nome: "Vitamina C", quantidade: 1, embalagem: "caixa", conteudoValor: 20, conteudoUnidade: "mg" })])
        await service.saveSubmissionReview(userId, { id: open.id, revisao: open.revisao, itens: open.propostas })
        expect(items.docs.find((doc) => doc.nome === "Açúcar")).toMatchObject({ quantidade: 2, embalagem: "caixa", conteudoValor: 1, conteudoUnidade: "kg" })
        expect(items.docs.find((doc) => doc.nome === "Vitamina C")).toMatchObject({ quantidade: 1, embalagem: "caixa", conteudoValor: 20, conteudoUnidade: "mg" })
        expect(items.docs.every((doc) => !("unidade" in doc))).toBe(true)
    })

    it("o mesmo código de barras salvo de novo soma as embalagens no mesmo item e mantém a embalagem cadastrada", async () => {
        let open = await openReview([review({ codigoBarras: "7891", quantidade: 2, conteudoValor: 1 })])
        await service.saveSubmissionReview(userId, { id: open.id, revisao: open.revisao, itens: open.propostas })
        open = await openReview([review({ nome: "Arroz Tio", codigoBarras: "789-1", quantidade: 3, embalagem: "saco", conteudoValor: 5 })])
        await service.saveSubmissionReview(userId, { id: open.id, revisao: open.revisao, itens: open.propostas })
        expect(items.docs).toHaveLength(1)
        expect(items.docs[0]).toMatchObject({ nome: "Arroz", codigoBarras: "7891", quantidade: 5, embalagem: "pacote", conteudoValor: 1, conteudoUnidade: "kg" })
    })

    it("códigos de barras diferentes continuam itens diferentes", async () => {
        const open = await openReview([review({ codigoBarras: "111" }), review({ codigoBarras: "222" })])
        await service.saveSubmissionReview(userId, { id: open.id, revisao: open.revisao, itens: open.propostas })
        expect(items.docs.map((doc) => doc.codigoBarras)).toEqual(["111", "222"])
    })

    it("dois salvamentos simultâneos com o mesmo código novo: o índice único recusa o segundo e o plano é refeito, somando", async () => {
        const open = await openReview([review({ codigoBarras: "7891", quantidade: 2 })])
        const find: Find = items.find
        let first = true
        // O outro salvamento grava o mesmo código logo depois de este ler a despensa (ainda sem o item).
        items.find = (...args: Parameters<Find>) => {
            const query = find(...args)
            if (!first) return query
            first = false
            return {
                ...query,
                lean: async () => {
                    const rows = await query.lean()
                    seedItem({ codigoBarras: "7891", quantidade: 1 })
                    return rows
                },
            }
        }
        const result = await service.saveSubmissionReview(userId, { id: open.id, revisao: open.revisao, itens: open.propostas })
        items.find = find
        expect(result).toEqual({ criados: 0, somados: 1, fotosDescartadas: 0 })
        expect(items.docs).toHaveLength(1)
        expect(items.docs[0]).toMatchObject({ codigoBarras: "7891", quantidade: 3, versao: 1 })
        expect(submissions.docs).toHaveLength(0)
    })

    it("código duplicado em todas as tentativas: 409 PANTRY_CHANGED e a conferência fica", async () => {
        const open = await openReview([review({ codigoBarras: "7891" })])
        const insertMany = items.insertMany
        items.insertMany = async () => {
            throw Object.assign(new Error("E11000 duplicate key"), { code: 11000 })
        }
        await expect(service.saveSubmissionReview(userId, { id: open.id, revisao: open.revisao, itens: open.propostas })).rejects.toMatchObject({ status: 409, code: "PANTRY_CHANGED" })
        items.insertMany = insertMany
        expect(items.docs).toHaveLength(0)
        expect((await service.getOpenSubmission(userId))?.status).toBe("conferencia")
    })

    it("só salva itens propostos nesta conferência, cada um uma vez", async () => {
        const open = await openReview([review()])
        await expect(service.saveSubmissionReview(userId, { id: open.id, revisao: open.revisao, itens: [review({ nome: "Inventado" })] })).rejects.toMatchObject({ status: 400, code: "REVIEW_ITEM_UNKNOWN" })
        await expect(service.saveSubmissionReview(userId, { id: open.id, revisao: open.revisao, itens: [open.propostas[0]!, { ...open.propostas[0]!, nome: "Cópia" }] })).rejects.toMatchObject({ status: 400, code: "REVIEW_ITEM_UNKNOWN" })
        expect(items.docs).toHaveLength(0)
        // Subconjunto editado vale.
        await service.saveSubmissionReview(userId, { id: open.id, revisao: open.revisao, itens: [{ ...open.propostas[0]!, nome: "Arroz integral" }] })
        expect(items.docs.map((doc) => doc.nome)).toEqual(["Arroz integral"])
    })

    it("soma que estoura o maior número finito não é gravada", async () => {
        seedItem({ quantidade: Number.MAX_VALUE })
        const open = await openReview([review({ quantidade: Number.MAX_VALUE })])
        await expect(service.saveSubmissionReview(userId, { id: open.id, revisao: open.revisao, itens: open.propostas })).rejects.toMatchObject({ status: 400, code: "QUANTITY_OVERFLOW" })
        expect(items.docs[0]!.quantidade).toBe(Number.MAX_VALUE)
        expect((await service.getOpenSubmission(userId))?.status).toBe("conferencia")
    })

    it("soma grande que cabe num número finito é gravada", async () => {
        seedItem({ quantidade: 1 })
        const open = await openReview([review({ quantidade: 1e306 })])
        await service.saveSubmissionReview(userId, { id: open.id, revisao: open.revisao, itens: open.propostas })
        expect(items.docs[0]!.quantidade).toBe(1e306)
    })

    it("rascunho para a fila de fotos: devolve o aberto ou cria um", async () => {
        const created = await service.openSubmissionDraft(userId)
        expect(created.status).toBe("rascunho")
        expect((await service.openSubmissionDraft(userId)).id).toBe(created.id)
        expect(submissions.docs).toHaveLength(1)
    })

    it("salvar sem conferência aberta é recusado", async () => {
        await expect(service.saveSubmissionReview(userId, { id: new Types.ObjectId().toHexString(), revisao: 0, itens: [review()] })).rejects.toMatchObject({ status: 409 })
    })

    it("reposição pequena tira o item de Em falta", async () => {
        seedItem({ quantidade: 0 })
        const open = await openReview([review({ quantidade: 0.0004 })])
        await service.saveSubmissionReview(userId, { id: open.id, revisao: open.revisao, itens: open.propostas })
        expect(items.docs[0]!.quantidade).toBe(0.0004)
    })

    it("salvamento concorrente que perde não apaga a foto gravada pelo vencedor", async () => {
        const arroz = seedItem()
        await service.addSubmissionPhoto(userId, photo("arroz.jpg"), "embalagem")
        const embalagem = (submissions.docs[0]!.fotos as { id: string }[])[0]!
        const open = await openReview([review({ fotos: [embalagem.id] })])
        const input = { id: open.id, revisao: open.revisao, itens: open.propostas }
        const find: Find = items.find
        let winner: Promise<unknown> | null = null
        // A primeira aba lê a despensa; a segunda salva inteira antes de a primeira copiar e gravar.
        items.find = (...args: Parameters<Find>) => {
            const query = find(...args)
            if (winner) return query
            return {
                ...query,
                lean: async () => {
                    const rows = await query.lean()
                    winner = service.saveSubmissionReview(userId, input)
                    await winner
                    return rows
                },
            }
        }
        await expect(service.saveSubmissionReview(userId, input)).rejects.toMatchObject({ status: 409 })
        items.find = find
        const saved = items.docs.find((doc) => String(doc._id) === String(arroz._id))!
        expect(saved.quantidade).toBe(3)
        const kept = (saved.fotos as { key: string }[]).map((foto) => foto.key)
        expect(kept).toHaveLength(1)
        const deleted = storage.deleteFile.mock.calls.map((call) => call[0])
        expect(deleted).not.toContain(kept[0])
        // A cópia do perdedor (outra chave) foi descartada.
        expect(deleted.some((key) => key.includes(`/itens/${String(arroz._id)}/`))).toBe(true)
        expect(trash.docs).toHaveLength(0)
    })
})

describe("Adicionar produto e Enviar nota (FOM-10)", () => {
    const ARROZ = "7891000100103"
    const OUTRO = "7891000100110"
    const codes = (...codigos: string[]) => ({ codigos, itemNota: null })

    beforeEach(() => {
        items.reset()
        submissions.reset()
        trash.reset()
        tasks.length = 0
        vi.clearAllMocks()
        readPantrySubmission.mockReset()
        storage.copyFile.mockImplementation(async () => undefined)
        storage.deleteFile.mockImplementation(async () => undefined)
        availability.mockResolvedValue({ available: true, reason: null })
    })

    /** Lê o envio aberto (a IA devolve `itens`) e roda a leitura em segundo plano. */
    async function readNow(itens: ReviewItem[] | null) {
        readPantrySubmission.mockResolvedValueOnce(itens ? (itens.length ? { kind: "itens", itens } : { kind: "vazio" }) : { kind: "vazio" })
        const dto = await service.startSubmissionReading(userId, "", shownRef())
        await runTasks()
        return dto
    }

    it("um envio é de um produto ou de uma nota: o outro tipo responde 409 sem subir a foto", async () => {
        await service.addSubmissionPhoto(userId, photo("frente.jpg"), "embalagem")
        await expect(service.addSubmissionPhoto(userId, photo("nota.jpg"), "nota")).rejects.toMatchObject({ status: 409, code: "SUBMISSION_KIND_MISMATCH", message: "Um envio é de um produto ou de uma nota. Leia ou descarte este envio para trocar." })
        expect(storage.uploadFile).toHaveBeenCalledTimes(1)
        submissions.reset()
        await service.addSubmissionPhoto(userId, photo("nota.jpg"), "nota")
        await expect(service.addSubmissionPhoto(userId, photo("frente.jpg"), "embalagem")).rejects.toMatchObject({ status: 409, code: "SUBMISSION_KIND_MISMATCH" })
    })

    it("um produto aceita até 8 fotos por envio; a nota não tem limite", async () => {
        for (let index = 0; index < 8; index += 1) await service.addSubmissionPhoto(userId, photo(`p${index}.jpg`), "embalagem")
        await expect(service.addSubmissionPhoto(userId, photo("p8.jpg"), "embalagem")).rejects.toMatchObject({ status: 400, code: "PHOTO_LIMIT" })
        submissions.reset()
        for (let index = 0; index < 10; index += 1) await service.addSubmissionPhoto(userId, photo(`n${index}.jpg`), "nota")
        expect((await service.getOpenSubmission(userId))?.fotos).toHaveLength(10)
    })

    it("guarda só os códigos aceitos lidos no aparelho (GTIN com dígito verificador certo, sem repetir)", async () => {
        const dto = await service.addSubmissionPhoto(userId, photo("codigo.jpg"), "embalagem", null, codes(ARROZ, "7891000100104", ARROZ, "abc", OUTRO))
        expect(dto.fotos[0]!.codigos).toEqual([ARROZ, "abc", OUTRO])
    })

    it("o envio de produto guarda o tipo ao pedir a leitura; sem fotos é texto", async () => {
        await service.addSubmissionPhoto(userId, photo("frente.jpg"), "embalagem")
        const dto = await service.startSubmissionReading(userId, "", shownRef())
        expect(dto.modo).toBe("produto")
        submissions.reset()
        expect((await service.startSubmissionReading(userId, "arroz", null)).modo).toBe("texto")
    })

    it("código de um produto já cadastrado: grava direto (+1 embalagem, rótulo sobrescreve, foto acrescentada sem trocar a capa) e avisa gravado", async () => {
        const arroz = seedItem({ codigoBarras: ARROZ, quantidade: 2, categorias: ["Grãos"], categoriasNormalizadas: ["graos"], fotos: [{ id: "capa", key: "despensa/x/itens/i/capa.jpg", mediaType: "image/jpeg", capa: true }] })
        const dto = await service.addSubmissionPhoto(userId, photo("codigo.jpg"), "embalagem", null, codes(ARROZ))
        const envioFoto = submissions.docs[0]!.fotos as { id: string; key: string }[]
        await readNow([review({ nome: "Arroz Tio João tipo 1", marca: "Tio João", conteudoValor: 1, conteudoUnidade: "kg", validade: "2027-03-31", categorias: ["Básicos"], embalagem: "saco", nutricional: { ...EMPTY_NUTRITION, sodioMg: 1 } })])

        const saved = items.docs.find((doc) => String(doc._id) === String(arroz._id))!
        expect(saved).toMatchObject({ nome: "Arroz Tio João tipo 1", nomeNormalizado: "arroz tio joao tipo 1", marca: "Tio João", quantidade: 3, embalagem: "pacote", conteudoValor: 1, conteudoUnidade: "kg", codigoBarras: ARROZ, validade: "2027-03-31", categorias: ["Grãos", "Básicos"], versao: 1 })
        expect((saved.nutricional as { sodioMg: number }).sodioMg).toBe(1)
        const fotos = saved.fotos as { id: string; key: string; capa: boolean }[]
        expect(fotos.map((foto) => [foto.id, foto.capa])).toEqual([
            ["capa", true],
            [envioFoto[0]!.id, false],
        ])
        expect(fotos[1]!.key).toMatch(new RegExp(`^despensa/${userId}/itens/${String(arroz._id)}/`))
        expect(submissions.docs).toHaveLength(0)
        expect(storage.deleteFile).toHaveBeenCalledWith(envioFoto[0]!.key)
        expect(trash.docs).toHaveLength(0)
        expect(recordAudit).toHaveBeenCalledWith(expect.objectContaining({ acao: "ATUALIZAR_PRODUTO_DESPENSA", entidadeId: String(arroz._id), depois: expect.objectContaining({ quantidade: 3, embalagensAdicionadas: 1 }) }))
        expect(publishUserEvent).toHaveBeenCalledWith(userId, "despensa-envio-atualizado", { id: dto.id, status: "gravado", itemId: String(arroz._id), embalagens: 1, fotosDescartadas: 0 })
    })

    it("a IA falhando não inutiliza o código lido no aparelho: grava direto; sem código, erro recuperável", async () => {
        seedItem({ codigoBarras: ARROZ, quantidade: 2 })
        const dto = await service.addSubmissionPhoto(userId, photo("codigo.jpg"), "embalagem", null, codes(ARROZ))
        readPantrySubmission.mockResolvedValueOnce({ kind: "erro", motivo: "JSON inválido" })
        await service.startSubmissionReading(userId, "", shownRef())
        await runTasks()
        expect(items.docs[0]).toMatchObject({ nome: "Arroz", quantidade: 3 })
        expect(submissions.docs).toHaveLength(0)
        expect(publishUserEvent).toHaveBeenCalledWith(userId, "despensa-envio-atualizado", expect.objectContaining({ id: dto.id, status: "gravado" }))

        await service.addSubmissionPhoto(userId, photo("novo.jpg"), "embalagem", null, codes(OUTRO))
        readPantrySubmission.mockResolvedValueOnce({ kind: "erro", motivo: "provedor fora" })
        await service.startSubmissionReading(userId, "", shownRef())
        await runTasks()
        expect(await service.getOpenSubmission(userId)).toMatchObject({ status: "conferencia", propostas: [expect.objectContaining({ nome: "", codigoBarras: OUTRO })] })

        submissions.reset()
        await service.addSubmissionPhoto(userId, photo("gato.jpg"), "embalagem")
        readPantrySubmission.mockResolvedValueOnce({ kind: "erro", motivo: "provedor fora" })
        await service.startSubmissionReading(userId, "", shownRef())
        await runTasks()
        expect(await service.getOpenSubmission(userId)).toMatchObject({ status: "erro", erro: "Não foi possível ler o envio." })
    })

    it("a confirmação do gravado direto fica consultável sem Pusher (produto, embalagens e fotos de fora), só para a dona", async () => {
        const fotos = Array.from({ length: 12 }, (_, index) => ({ id: `f${index}`, key: `k${index}`, mediaType: "image/jpeg", capa: index === 0 }))
        const arroz = seedItem({ codigoBarras: ARROZ, fotos })
        const dto = await service.addSubmissionPhoto(userId, photo("codigo.jpg"), "embalagem", null, codes(ARROZ))
        await readNow([])
        expect(await getSaveReceipt(userId, dto.id)).toEqual({ id: dto.id, status: "gravado", itemId: String(arroz._id), embalagens: 1, fotosDescartadas: 1 })
        expect(await getSaveReceipt(new Types.ObjectId().toHexString(), dto.id)).toBeNull()
        expect(await getSaveReceipt(userId, "nao-e-id")).toBeNull()
    })

    it("foto que chega com a leitura já começada (no meio do upload) não entra no envio e é apagada", async () => {
        await service.addSubmissionPhoto(userId, photo("frente.jpg"), "embalagem")
        storage.uploadFile.mockImplementationOnce(async () => {
            await service.startSubmissionReading(userId, "", shownRef())
            return {}
        })
        await expect(service.addSubmissionPhoto(userId, photo("verso.jpg"), "embalagem", shownRef()!.id)).rejects.toMatchObject({ status: 409, code: "SUBMISSION_PROCESSING" })
        expect(submissions.docs[0]!.fotos).toHaveLength(1)
        expect(storage.deleteFile).toHaveBeenCalledWith(expect.stringContaining("/envios/"))
    })

    it("duas fotos de produto ao mesmo tempo com 7 no envio: só uma entra (teto de 8 na escrita)", async () => {
        for (let index = 0; index < 7; index += 1) await service.addSubmissionPhoto(userId, photo(`p${index}.jpg`), "embalagem")
        storage.uploadFile.mockImplementationOnce(async () => {
            await service.addSubmissionPhoto(userId, photo("outra-aba.jpg"), "embalagem", shownRef()!.id)
            return {}
        })
        await expect(service.addSubmissionPhoto(userId, photo("esta.jpg"), "embalagem", shownRef()!.id)).rejects.toMatchObject({ status: 400, code: "PHOTO_LIMIT" })
        expect(submissions.docs[0]!.fotos).toHaveLength(8)
        expect(storage.deleteFile).toHaveBeenCalledTimes(1)
    })

    it("só o código (sem rótulo legível) de um produto cadastrado: soma 1 e acrescenta a foto, sem mudar o nome", async () => {
        seedItem({ codigoBarras: ARROZ, quantidade: 2 })
        await service.addSubmissionPhoto(userId, photo("codigo.jpg"), "embalagem", null, codes(ARROZ))
        await readNow([])
        expect(items.docs[0]).toMatchObject({ nome: "Arroz", quantidade: 3, conteudoValor: 5, conteudoUnidade: "kg" })
        expect(items.docs[0]!.fotos).toHaveLength(1)
        expect(submissions.docs).toHaveLength(0)
    })

    it("produto no teto de 12 fotos: soma, mas as novas não entram (as atuais ficam) e o aviso conta as descartadas", async () => {
        const fotos = Array.from({ length: 12 }, (_, index) => ({ id: `f${index}`, key: `k${index}`, mediaType: "image/jpeg", capa: index === 0 }))
        seedItem({ codigoBarras: ARROZ, fotos })
        const dto = await service.addSubmissionPhoto(userId, photo("codigo.jpg"), "embalagem", null, codes(ARROZ))
        await readNow([])
        expect((items.docs[0]!.fotos as { id: string }[]).map((foto) => foto.id)).toEqual(fotos.map((foto) => foto.id))
        expect(storage.copyFile).not.toHaveBeenCalled()
        expect(publishUserEvent).toHaveBeenCalledWith(userId, "despensa-envio-atualizado", expect.objectContaining({ id: dto.id, status: "gravado", fotosDescartadas: 1 }))
    })

    it("ajuste concorrente no meio do gravar direto: a soma é refeita sobre a versão nova", async () => {
        const arroz = seedItem({ codigoBarras: ARROZ, quantidade: 2 })
        await service.addSubmissionPhoto(userId, photo("codigo.jpg"), "embalagem", null, codes(ARROZ))
        const findOne = items.findOne
        let first = true
        items.findOne = (filter: Record<string, unknown>) => {
            const query = findOne(filter)
            if (!first || String(filter._id) !== String(arroz._id)) return query
            first = false
            return {
                ...query,
                lean: async () => {
                    const row = await query.lean()
                    await items.updateOne({ _id: arroz._id }, { $set: { quantidade: 5 }, $inc: { versao: 1 } })
                    return row
                },
            }
        }
        await readNow([])
        items.findOne = findOne
        expect(items.docs[0]).toMatchObject({ quantidade: 6, versao: 2 })
    })

    it("código que não está na despensa: conferência de 1 produto novo com o código lido", async () => {
        seedItem({ codigoBarras: OUTRO })
        await service.addSubmissionPhoto(userId, photo("frente.jpg"), "embalagem", null, codes(ARROZ))
        await readNow([review({ nome: "Arroz Tio João" })])
        const open = (await service.getOpenSubmission(userId))!
        expect(open).toMatchObject({ status: "conferencia", modo: "produto", propostas: [expect.objectContaining({ nome: "Arroz Tio João", codigoBarras: ARROZ, quantidade: 1 })] })
        expect(items.docs[0]).toMatchObject({ quantidade: 2 })
    })

    it("só o código de um produto novo: proposta sem nome (a conferência pede o nome)", async () => {
        await service.addSubmissionPhoto(userId, photo("codigo.jpg"), "embalagem", null, codes(ARROZ))
        await readNow([])
        expect(await service.getOpenSubmission(userId)).toMatchObject({ status: "conferencia", propostas: [expect.objectContaining({ nome: "", codigoBarras: ARROZ, quantidade: 1 })] })
    })

    it("fotos com códigos diferentes nunca gravam direto: vão para a conferência", async () => {
        seedItem({ codigoBarras: ARROZ })
        await service.addSubmissionPhoto(userId, photo("a.jpg"), "embalagem", null, codes(ARROZ))
        await service.addSubmissionPhoto(userId, photo("b.jpg"), "embalagem", null, codes(OUTRO))
        await readNow([review()])
        expect((await service.getOpenSubmission(userId))?.status).toBe("conferencia")
        expect(items.docs[0]).toMatchObject({ quantidade: 2, versao: 0 })
    })

    it("o código que a IA leu só vale com o dígito verificador certo", async () => {
        seedItem({ codigoBarras: ARROZ })
        await service.addSubmissionPhoto(userId, photo("frente.jpg"), "embalagem")
        await readNow([review({ codigoBarras: "7891000100104" })])
        expect(await service.getOpenSubmission(userId)).toMatchObject({ status: "conferencia", propostas: [expect.objectContaining({ codigoBarras: null })] })
        submissions.reset()
        await service.addSubmissionPhoto(userId, photo("frente.jpg"), "embalagem")
        await readNow([review({ codigoBarras: ARROZ })])
        expect(submissions.docs).toHaveLength(0)
        expect(items.docs[0]).toMatchObject({ quantidade: 3 })
    })

    it("nada lido (nem código nem rótulo): volta ao rascunho com o aviso", async () => {
        await service.addSubmissionPhoto(userId, photo("gato.jpg"), "embalagem")
        await readNow([])
        expect(await service.getOpenSubmission(userId)).toMatchObject({ status: "rascunho", semItens: true })
    })

    it("envio de nota: os itens lidos vão para o depara (linhasNota), sem propostas", async () => {
        await service.addSubmissionPhoto(userId, photo("nota.jpg"), "nota")
        const linha = { chave: "l1", descricao: "LEITE INT PIRACANJUBA 1L", codigo: null, quantidadeNota: 2, unidadeNota: "UN", valor: 9.98, item: review({ nome: "Leite integral", quantidade: 2 }) }
        readPantrySubmission.mockResolvedValueOnce({ kind: "itens", itens: [linha.item], linhas: [linha] })
        await service.startSubmissionReading(userId, "", shownRef())
        await runTasks()
        expect(readPantrySubmission).toHaveBeenCalledWith(expect.objectContaining({ modo: "nota" }))
        expect(await service.getOpenSubmission(userId)).toMatchObject({ status: "conferencia", modo: "nota", propostas: [], linhasNota: [expect.objectContaining({ chave: "l1", descricao: "LEITE INT PIRACANJUBA 1L", valor: 9.98 })] })
    })

    it("salvar a conferência de um envio de nota é recusado (é o depara que conclui)", async () => {
        await service.addSubmissionPhoto(userId, photo("nota.jpg"), "nota")
        const linha = { chave: "l1", descricao: "ARROZ", codigo: null, quantidadeNota: 1, unidadeNota: "UN", valor: null, item: review() }
        readPantrySubmission.mockResolvedValueOnce({ kind: "itens", itens: [linha.item], linhas: [linha] })
        await service.startSubmissionReading(userId, "", shownRef())
        await runTasks()
        const open = (await service.getOpenSubmission(userId))!
        await expect(service.saveSubmissionReview(userId, { id: open.id, revisao: open.revisao, itens: [linha.item] })).rejects.toMatchObject({ status: 409 })
    })
})
