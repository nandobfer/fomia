import { beforeEach, describe, expect, it, vi } from "vitest"
import { Types } from "mongoose"
import { memoryModel } from "../helpers/memory-model"
import { memoryTransaction } from "../helpers/memory-transaction"
import { EMPTY_NUTRITION, type ReviewItem } from "@/features/despensa/schemas"
import type { DeparaLineDto } from "@/features/despensa/types"

/**
 * Depara da nota no servidor: fotos do produto novo presas ao item da nota, leitura por item (tentativa própria, código
 * já cadastrado vira vínculo), conclusão em transação (vínculo soma e guarda o nome da nota, produto novo com capa e
 * nome da nota, ignorar não grava, tudo decidido, mesmo código juntado e E11000 refeito) e a leitura parada.
 */

const items = memoryModel({ unique: [(doc) => (typeof doc.codigoBarras === "string" ? `${String(doc.userId)}:${doc.codigoBarras}` : null)] })
const submissions = memoryModel()
const trash = memoryModel()
const tasks: (() => Promise<unknown>)[] = []
const storage = { uploadFile: vi.fn(async () => ({})), copyFile: vi.fn(async () => undefined), deleteFile: vi.fn(async () => undefined) }
const publishUserEvent = vi.fn(async () => undefined)
const recordAudit = vi.fn(async () => undefined)
const readPantrySubmission = vi.fn()

vi.mock("@/lib/db", () => ({ dbConnect: vi.fn(async () => undefined) }))
vi.mock("@/lib/db/transaction", () => ({ withTransaction: memoryTransaction(items, submissions, trash) }))
vi.mock("@/lib/db/models/PantryItem", () => ({ PantryItem: items }))
vi.mock("@/lib/db/models/PantrySubmission", () => ({ PantrySubmission: submissions }))
vi.mock("@/lib/db/models/PantryStorageTrash", () => ({ PantryStorageTrash: trash }))
vi.mock("@nandobfer/integracoes/storage-s3/server", () => storage)
vi.mock("@/lib/after-response", () => ({ runAfterResponse: (_label: string, task: () => Promise<unknown>) => void tasks.push(task) }))
vi.mock("@/lib/pusher/channels", () => ({ publishUserEvent }))
vi.mock("@/lib/audit/record", () => ({ recordAudit }))
vi.mock("@/features/despensa/server/agent-settings", () => ({
    loadPantryAgentSettings: async () => ({ settings: { enabled: true, provider: "gemini", model: "gemini-x", agent: null, variant: null, temperature: null, maxOutputTokens: null, fallbacks: [], instrucoes: "" }, isDefault: false }),
    pantryAgentAvailability: async () => ({ available: true, reason: null }),
}))
vi.mock("@/features/despensa/server/reader", () => ({ readPantrySubmission: (input: unknown) => readPantrySubmission(input) }))

const submissionsService = await import("@/features/despensa/server/submissions")
const depara = await import("@/features/despensa/server/depara")
const { reconcileStaleDeparaReadings } = await import("@/features/despensa/server/reconcile")

const userId = new Types.ObjectId().toHexString()
const ARROZ = "7891000100103"
const photo = (name: string) => new File([new Uint8Array(16)], name, { type: "image/jpeg" })
const runTasks = async () => {
    while (tasks.length) await tasks.shift()!()
}
const review = (overrides: Partial<ReviewItem> = {}): ReviewItem => ({ chave: crypto.randomUUID(), nome: "Arroz", quantidade: 1, embalagem: "pacote", conteudoValor: 5, conteudoUnidade: "kg", categorias: [], marca: null, codigoBarras: null, nutricional: { ...EMPTY_NUTRITION }, nutricionalExtra: [], fotos: [], foraDaNota: false, validade: null, ...overrides })
const line = (chave: string, descricao: string, item: Partial<ReviewItem> = {}): DeparaLineDto => ({ chave, descricao, codigo: null, quantidadeNota: item.quantidade ?? 1, unidadeNota: "UN", valor: 10, item: review({ chave, ...item }) })
const seedItem = (overrides: Record<string, unknown> = {}) =>
    items.seed({ userId: new Types.ObjectId(userId), nome: "Arroz", nomeNormalizado: "arroz", quantidade: 2, embalagem: "pacote", conteudoValor: 5, conteudoUnidade: "kg", categorias: [], categoriasNormalizadas: [], marca: null, codigoBarras: null, nutricional: { ...EMPTY_NUTRITION }, nutricionalExtra: [], fotos: [], nomesNota: [], versao: 0, ...overrides })
const ref = () => {
    const doc = submissions.docs[0]!
    return { id: String(doc._id), revisao: doc.revisao as number }
}

/** Abre o depara com estes itens da nota. */
async function openDepara(linhas: DeparaLineDto[]) {
    await submissionsService.addSubmissionPhoto(userId, photo("nota.jpg"), "nota")
    readPantrySubmission.mockResolvedValueOnce({ kind: "itens", itens: linhas.map((row) => row.item), linhas })
    await submissionsService.startSubmissionReading(userId, "", ref())
    await runTasks()
    const open = (await submissionsService.getOpenSubmission(userId))!
    expect(open).toMatchObject({ status: "conferencia", modo: "nota" })
    return open
}

/** Foto do produto novo do item `chave` (com os códigos lidos no aparelho). */
const addNewProductPhoto = (chave: string, codigos: string[] = []) => submissionsService.addSubmissionPhoto(userId, photo(`${chave}.jpg`), "embalagem", ref().id, { codigos, itemNota: chave })

/** Id da leitura atual do item `chave` (a que a tela conferiu). */
const leituraOf = (chave: string) => ((submissions.docs[0]!.deparaLeituras as { chave: string; id?: string }[] | undefined) ?? []).find((row) => row.chave === chave)?.id ?? "sem-leitura"

/** "Ler com IA" do produto novo do item `chave`, com a IA devolvendo `itens` (ou nada). */
async function readNewProduct(chave: string, itens: ReviewItem[] = [review({ chave })]) {
    readPantrySubmission.mockResolvedValueOnce(itens.length ? { kind: "itens", itens } : { kind: "vazio" })
    await depara.startDeparaReading(userId, { ...ref(), chave })
    await runTasks()
}

describe("depara da nota", () => {
    beforeEach(() => {
        items.reset()
        submissions.reset()
        trash.reset()
        tasks.length = 0
        vi.clearAllMocks()
        readPantrySubmission.mockReset()
    })

    it("foto do produto novo só entra no depara aberto e num item da nota", async () => {
        await submissionsService.addSubmissionPhoto(userId, photo("nota.jpg"), "nota")
        await expect(submissionsService.addSubmissionPhoto(userId, photo("p.jpg"), "embalagem", ref().id, { codigos: [], itemNota: "l1" })).rejects.toMatchObject({ status: 409, code: "SUBMISSION_NOT_IN_DEPARA" })
        submissions.reset()
        await openDepara([line("l1", "ARROZ")])
        await expect(addNewProductPhoto("nao-existe")).rejects.toMatchObject({ status: 404 })
        const dto = await addNewProductPhoto("l1", [ARROZ])
        expect(dto.fotos.find((foto) => foto.itemNota === "l1")).toMatchObject({ tipo: "embalagem", codigos: [ARROZ] })
    })

    it("vínculo: soma a quantidade da nota, guarda o nome da nota e apaga o envio, com auditoria", async () => {
        const leite = seedItem({ nome: "Leite integral", nomeNormalizado: "leite integral", quantidade: 1, embalagem: "caixa", conteudoValor: 1, conteudoUnidade: "l", nomesNota: ["LEITE INT ITALAC"] })
        const open = await openDepara([line("l1", "LEITE INT PIRACANJUBA 1L", { nome: "Leite integral", quantidade: 2, embalagem: "caixa" })])
        const result = await depara.concludeDepara(userId, { id: open.id, revisao: open.revisao, linhas: [{ chave: "l1", destino: { tipo: "existente", id: String(leite._id), quantidade: 3 } }] })
        expect(result).toEqual({ vinculados: 1, criados: 0, ignorados: 0, fotosDescartadas: 0 })
        expect(items.docs[0]).toMatchObject({ nome: "Leite integral", quantidade: 4, nomesNota: ["LEITE INT ITALAC", "LEITE INT PIRACANJUBA 1L"], nomesNotaNormalizados: ["leite int italac", "leite int piracanjuba 1l"], versao: 1 })
        expect(submissions.docs).toHaveLength(0)
        expect(trash.docs).toHaveLength(0)
        expect(recordAudit).toHaveBeenCalledWith(expect.objectContaining({ acao: "CONCLUIR_NOTA_DESPENSA", depois: expect.objectContaining({ vinculados: 1, somados: [String(leite._id)] }) }))
    })

    it("vínculo só soma: código, marca e categorias da linha da nota não entram no cadastro", async () => {
        const leite = seedItem({ nome: "Leite integral", codigoBarras: null, marca: null })
        const open = await openDepara([line("l1", "LEITE INT 1L", { nome: "Leite integral", codigoBarras: "7891000100103", marca: "Italac", categorias: ["Laticínios"] })])
        await depara.concludeDepara(userId, { id: open.id, revisao: open.revisao, linhas: [{ chave: "l1", destino: { tipo: "existente", id: String(leite._id), quantidade: 1 } }] })
        expect(items.docs[0]).toMatchObject({ codigoBarras: null, marca: null, categorias: [], quantidade: 3 })
    })

    it("produto novo: exige foto; criado com o nome do rótulo, a capa e o nome da nota", async () => {
        const open = await openDepara([line("l1", "BISC RECH NEGRESCO", { nome: "Biscoito recheado" })])
        const novo = review({ chave: "l1", nome: "Biscoito Negresco 140 g", marca: "Nestlé" })
        await expect(depara.concludeDepara(userId, { id: open.id, revisao: open.revisao, linhas: [{ chave: "l1", destino: { tipo: "novo", item: novo, leituraId: "sem-leitura" } }] })).rejects.toMatchObject({ status: 400, code: "DEPARA_PHOTO_REQUIRED" })
        await addNewProductPhoto("l1")
        await addNewProductPhoto("l1")
        await readNewProduct("l1", [novo])
        const fotos = (submissions.docs[0]!.fotos as { id: string; itemNota: string | null }[]).filter((foto) => foto.itemNota === "l1")
        const result = await depara.concludeDepara(userId, { ...ref(), linhas: [{ chave: "l1", destino: { tipo: "novo", item: { ...novo, fotos: [fotos[1]!.id] }, leituraId: leituraOf("l1") } }] })
        expect(result).toMatchObject({ criados: 1, vinculados: 0 })
        const created = items.docs[0]!
        expect(created).toMatchObject({ nome: "Biscoito Negresco 140 g", marca: "Nestlé", nomesNota: ["BISC RECH NEGRESCO"], quantidade: 1 })
        expect((created.fotos as { id: string; capa: boolean }[]).map((foto) => [foto.id, foto.capa])).toEqual([
            [fotos[1]!.id, true],
            [fotos[0]!.id, false],
        ])
    })

    it("item ignorado não grava nada; item indeciso ou repetido é recusado", async () => {
        const arroz = seedItem()
        const open = await openDepara([line("l1", "ARROZ"), line("l2", "SACOLA")])
        await expect(depara.concludeDepara(userId, { id: open.id, revisao: open.revisao, linhas: [{ chave: "l1", destino: { tipo: "existente", id: String(arroz._id), quantidade: 1 } }] })).rejects.toMatchObject({ status: 400, code: "DEPARA_INCOMPLETE" })
        await expect(depara.concludeDepara(userId, { id: open.id, revisao: open.revisao, linhas: [{ chave: "l1", destino: { tipo: "ignorar" } }, { chave: "l1", destino: { tipo: "ignorar" } }] })).rejects.toMatchObject({ status: 400, code: "DEPARA_ITEM_UNKNOWN" })
        const result = await depara.concludeDepara(userId, { id: open.id, revisao: open.revisao, linhas: [{ chave: "l1", destino: { tipo: "existente", id: String(arroz._id), quantidade: 1 } }, { chave: "l2", destino: { tipo: "ignorar" } }] })
        expect(result).toMatchObject({ vinculados: 1, ignorados: 1 })
        expect(items.docs).toHaveLength(1)
        expect(items.docs[0]).toMatchObject({ quantidade: 3, nomesNota: ["ARROZ"] })
    })

    it("dois itens para o mesmo produto somam os dois", async () => {
        const arroz = seedItem()
        const open = await openDepara([line("l1", "ARROZ TIO JOAO"), line("l2", "ARROZ CAMIL")])
        const id = String(arroz._id)
        await depara.concludeDepara(userId, { id: open.id, revisao: open.revisao, linhas: [{ chave: "l1", destino: { tipo: "existente", id, quantidade: 1 } }, { chave: "l2", destino: { tipo: "existente", id, quantidade: 2 } }] })
        expect(items.docs[0]).toMatchObject({ quantidade: 5, nomesNota: ["ARROZ TIO JOAO", "ARROZ CAMIL"], versao: 1 })
    })

    it("produto novo com código já cadastrado vira vínculo; dois novos com o mesmo código viram um produto", async () => {
        const arroz = seedItem({ codigoBarras: ARROZ })
        const open = await openDepara([line("l1", "ARROZ"), line("l2", "CAFE PILAO"), line("l3", "CAFE PILAO 500G")])
        for (const chave of ["l1", "l2", "l3"]) {
            await addNewProductPhoto(chave)
            await readNewProduct(chave)
        }
        const linhas = [
            { chave: "l1", destino: { tipo: "novo" as const, item: review({ chave: "l1", codigoBarras: ARROZ }), leituraId: leituraOf("l1") } },
            { chave: "l2", destino: { tipo: "novo" as const, item: review({ chave: "l2", nome: "Café Pilão", codigoBarras: "7896024900012" }), leituraId: leituraOf("l2") } },
            { chave: "l3", destino: { tipo: "novo" as const, item: review({ chave: "l3", nome: "Café Pilão", codigoBarras: "7896024900012", quantidade: 2 }), leituraId: leituraOf("l3") } },
        ]
        const result = await depara.concludeDepara(userId, { id: open.id, revisao: ref().revisao, linhas })
        expect(result).toMatchObject({ vinculados: 1, criados: 1 })
        expect(items.docs.find((doc) => String(doc._id) === String(arroz._id))).toMatchObject({ quantidade: 3, nomesNota: ["ARROZ"] })
        const cafe = items.docs.find((doc) => doc.codigoBarras === "7896024900012")!
        expect(cafe).toMatchObject({ quantidade: 3, nomesNota: ["CAFE PILAO", "CAFE PILAO 500G"] })
        expect(cafe.fotos).toHaveLength(2)
    })

    it("o mesmo código criado por outro salvamento no meio (E11000): o plano é refeito e vira vínculo", async () => {
        const open = await openDepara([line("l1", "ARROZ")])
        await addNewProductPhoto("l1")
        await readNewProduct("l1")
        // O outro salvamento grava o mesmo código logo depois de este ler a despensa (ainda sem o item).
        const find = items.find
        let first = true
        items.find = (...args: Parameters<typeof find>) => {
            const query = find(...args)
            if (!first) return query
            first = false
            return {
                ...query,
                lean: async () => {
                    const rows = await query.lean()
                    seedItem({ codigoBarras: ARROZ, quantidade: 1 })
                    return rows
                },
            }
        }
        const result = await depara.concludeDepara(userId, { id: open.id, revisao: ref().revisao, linhas: [{ chave: "l1", destino: { tipo: "novo", item: review({ chave: "l1", codigoBarras: ARROZ }), leituraId: leituraOf("l1") } }] })
        items.find = find
        expect(result).toMatchObject({ vinculados: 1, criados: 0 })
        expect(items.docs).toHaveLength(1)
        expect(items.docs[0]).toMatchObject({ quantidade: 2, versao: 1 })
    })

    it("produto escolhido que saiu da despensa: 404 e nada é gravado", async () => {
        const open = await openDepara([line("l1", "ARROZ")])
        await expect(depara.concludeDepara(userId, { id: open.id, revisao: open.revisao, linhas: [{ chave: "l1", destino: { tipo: "existente", id: new Types.ObjectId().toHexString(), quantidade: 1 } }] })).rejects.toMatchObject({ status: 404 })
        expect(submissions.docs).toHaveLength(1)
    })

    it("envio mudado (outra revisão): 409", async () => {
        const arroz = seedItem()
        const open = await openDepara([line("l1", "ARROZ")])
        await expect(depara.concludeDepara(userId, { id: open.id, revisao: open.revisao - 1, linhas: [{ chave: "l1", destino: { tipo: "existente", id: String(arroz._id), quantidade: 1 } }] })).rejects.toMatchObject({ status: 409 })
    })

    it("vínculo vindo da leitura (código já cadastrado): o rótulo lido e as fotos entram no produto, sem apagar a foto", async () => {
        const arroz = seedItem({ codigoBarras: ARROZ, marca: null, validade: null, fotos: [{ id: "capa", key: "k/capa.jpg", mediaType: "image/jpeg", capa: true }] })
        const open = await openDepara([line("l1", "ARROZ TJ 5KG")])
        await addNewProductPhoto("l1", [ARROZ])
        await readNewProduct("l1", [review({ chave: "l1", nome: "Arroz Tio João", marca: "Tio João", validade: "2027-05-31" })])
        expect((await submissionsService.getOpenSubmission(userId))!.deparaLeituras[0]).toMatchObject({ existenteId: String(arroz._id) })
        const foto = (submissions.docs[0]!.fotos as { id: string; key: string; itemNota: string | null }[]).find((row) => row.itemNota === "l1")!
        await depara.concludeDepara(userId, { id: open.id, revisao: ref().revisao, linhas: [{ chave: "l1", destino: { tipo: "existente", id: String(arroz._id), quantidade: 1, leituraId: leituraOf("l1") } }] })
        const saved = items.docs[0]!
        expect(saved).toMatchObject({ nome: "Arroz Tio João", marca: "Tio João", validade: "2027-05-31", quantidade: 3, codigoBarras: ARROZ, nomesNota: ["ARROZ TJ 5KG"] })
        const fotos = saved.fotos as { id: string; key: string; capa: boolean }[]
        expect(fotos.map((row) => [row.id, row.capa])).toEqual([
            ["capa", true],
            [foto.id, false],
        ])
        expect(fotos[1]!.key).toMatch(new RegExp(`/itens/${String(arroz._id)}/`))
    })

    it("as fotos mudaram depois da leitura: o resultado deixa de valer e concluir pede nova leitura (409)", async () => {
        const open = await openDepara([line("l1", "CAFE")])
        await addNewProductPhoto("l1")
        await readNewProduct("l1", [review({ chave: "l1", nome: "Café Pilão" })])
        expect((await submissionsService.getOpenSubmission(userId))!.deparaLeituras[0]).toMatchObject({ status: "pronto" })
        const antiga = leituraOf("l1")
        const errada = (submissions.docs[0]!.fotos as { id: string; itemNota: string | null }[]).find((row) => row.itemNota === "l1")!
        await submissionsService.removeSubmissionPhoto(userId, errada.id)
        await addNewProductPhoto("l1")
        expect((await submissionsService.getOpenSubmission(userId))!.deparaLeituras).toEqual([])
        const item = review({ chave: "l1", nome: "Café Pilão" })
        await expect(depara.concludeDepara(userId, { id: open.id, revisao: ref().revisao, linhas: [{ chave: "l1", destino: { tipo: "novo", item, leituraId: antiga } }] })).rejects.toMatchObject({ status: 409, code: "DEPARA_READING_STALE" })
        expect(items.docs).toHaveLength(0)
        await readNewProduct("l1", [review({ chave: "l1", nome: "Chá Matte" })])
        await depara.concludeDepara(userId, { id: open.id, revisao: ref().revisao, linhas: [{ chave: "l1", destino: { tipo: "novo", item: review({ chave: "l1", nome: "Chá Matte" }), leituraId: leituraOf("l1") } }] })
        expect(items.docs[0]).toMatchObject({ nome: "Chá Matte" })
    })

    it("leitura refeita (mesmas fotos, outra aba): o produto conferido da leitura antiga é recusado (409)", async () => {
        const open = await openDepara([line("l1", "CAFE")])
        await addNewProductPhoto("l1")
        await readNewProduct("l1", [review({ chave: "l1", nome: "Café Pilão" })])
        const antiga = leituraOf("l1")
        await readNewProduct("l1", [review({ chave: "l1", nome: "Chá Matte" })])
        expect(leituraOf("l1")).not.toBe(antiga)
        await expect(depara.concludeDepara(userId, { id: open.id, revisao: ref().revisao, linhas: [{ chave: "l1", destino: { tipo: "novo", item: review({ chave: "l1", nome: "Café Pilão" }), leituraId: antiga } }] })).rejects.toMatchObject({ status: 409, code: "DEPARA_READING_STALE" })
        expect(items.docs).toHaveLength(0)
    })

    it("vínculo da leitura só vai para o produto que ela identificou, e só se ele ainda tiver o código lido", async () => {
        const cafe = seedItem({ nome: "Café", nomeNormalizado: "cafe", codigoBarras: "7896024900012" })
        const arroz = seedItem({ codigoBarras: ARROZ })
        const open = await openDepara([line("l1", "CAFE PILAO")])
        await addNewProductPhoto("l1", ["7896024900012"])
        await readNewProduct("l1", [review({ chave: "l1", nome: "Café Pilão" })])
        const leituraId = leituraOf("l1")
        await expect(depara.concludeDepara(userId, { id: open.id, revisao: ref().revisao, linhas: [{ chave: "l1", destino: { tipo: "existente", id: String(arroz._id), quantidade: 1, leituraId } }] })).rejects.toMatchObject({ status: 409, code: "DEPARA_READING_MISMATCH" })
        // O café trocou de código no meio: o rótulo lido não é mais dele.
        items.docs.find((doc) => String(doc._id) === String(cafe._id))!.codigoBarras = "7891000100110"
        await expect(depara.concludeDepara(userId, { id: open.id, revisao: ref().revisao, linhas: [{ chave: "l1", destino: { tipo: "existente", id: String(cafe._id), quantidade: 1, leituraId } }] })).rejects.toMatchObject({ status: 409, code: "DEPARA_READING_MISMATCH" })
        expect(items.docs.map((doc) => [doc.nome, doc.quantidade])).toEqual([
            ["Café", 2],
            ["Arroz", 2],
        ])
    })

    it("o teto de 8 fotos do item vale também na escrita: foto que chega com o item já cheio é recusada e apagada", async () => {
        await openDepara([line("l1", "CAFE")])
        for (let index = 0; index < 7; index += 1) await addNewProductPhoto("l1")
        // Duas abas passam pela conferência com 7; a outra grava a 8ª durante o upload desta.
        let raced = false
        storage.uploadFile.mockImplementationOnce(async () => {
            if (!raced) {
                raced = true
                await addNewProductPhoto("l1")
            }
            return {}
        })
        await expect(addNewProductPhoto("l1")).rejects.toMatchObject({ status: 400, code: "PHOTO_LIMIT" })
        expect((submissions.docs[0]!.fotos as { itemNota: string | null }[]).filter((row) => row.itemNota === "l1")).toHaveLength(8)
        expect(storage.deleteFile).toHaveBeenCalledTimes(1)
    })

    describe("leitura do produto novo", () => {
        it("sem foto é recusada; com foto roda em segundo plano com o nome do rótulo e a quantidade da nota", async () => {
            await openDepara([line("l1", "LEITE COND MOCA", { nome: "Leite condensado", quantidade: 3, embalagem: "lata" })])
            await expect(depara.startDeparaReading(userId, { ...ref(), chave: "l1" })).rejects.toMatchObject({ status: 400, code: "DEPARA_PHOTO_REQUIRED" })
            await addNewProductPhoto("l1")
            readPantrySubmission.mockResolvedValueOnce({ kind: "itens", itens: [review({ nome: "Leite Condensado Moça 395 g", quantidade: 1, embalagem: "lata" })] })
            const dto = await depara.startDeparaReading(userId, { ...ref(), chave: "l1" })
            expect(dto.deparaLeituras).toEqual([{ chave: "l1", status: "processando", item: null, existenteId: null, fotos: [], id: expect.any(String) }])
            await runTasks()
            expect(readPantrySubmission).toHaveBeenCalledWith(expect.objectContaining({ modo: "produto", descricaoNota: "LEITE COND MOCA", fotos: [expect.objectContaining({ tipo: "embalagem" })] }))
            const open = (await submissionsService.getOpenSubmission(userId))!
            expect(open.deparaLeituras).toEqual([{ chave: "l1", status: "pronto", existenteId: null, id: dto.deparaLeituras[0]!.id, fotos: [open.fotos.find((foto) => foto.itemNota === "l1")!.id], item: expect.objectContaining({ chave: "l1", nome: "Leite Condensado Moça 395 g", quantidade: 3 }) }])
            expect(publishUserEvent).toHaveBeenCalledWith(userId, "despensa-envio-atualizado", { id: open.id, status: "conferencia" })
        })

        it("a IA falhando não inutiliza o código lido no aparelho; sem código, erro", async () => {
            const arroz = seedItem({ codigoBarras: ARROZ })
            await openDepara([line("l1", "ARROZ"), line("l2", "CAFE")])
            await addNewProductPhoto("l1", [ARROZ])
            await addNewProductPhoto("l2")
            readPantrySubmission.mockResolvedValueOnce({ kind: "erro", motivo: "JSON inválido" })
            await depara.startDeparaReading(userId, { ...ref(), chave: "l1" })
            await runTasks()
            readPantrySubmission.mockResolvedValueOnce({ kind: "erro", motivo: "JSON inválido" })
            await depara.startDeparaReading(userId, { ...ref(), chave: "l2" })
            await runTasks()
            const leituras = (await submissionsService.getOpenSubmission(userId))!.deparaLeituras
            expect(leituras.find((row) => row.chave === "l1")).toMatchObject({ status: "pronto", existenteId: String(arroz._id), item: expect.objectContaining({ codigoBarras: ARROZ }) })
            expect(leituras.find((row) => row.chave === "l2")).toMatchObject({ status: "erro", item: null })
        })

        it("código lido de um produto já cadastrado: a leitura aponta o produto (vínculo)", async () => {
            const arroz = seedItem({ codigoBarras: ARROZ })
            await openDepara([line("l1", "ARROZ")])
            await addNewProductPhoto("l1", [ARROZ])
            readPantrySubmission.mockResolvedValueOnce({ kind: "vazio" })
            await depara.startDeparaReading(userId, { ...ref(), chave: "l1" })
            await runTasks()
            expect((await submissionsService.getOpenSubmission(userId))!.deparaLeituras[0]).toMatchObject({ status: "pronto", existenteId: String(arroz._id) })
        })

        it("leitura cancelada ou substituída não grava; parada há mais de 15 min vira erro", async () => {
            await openDepara([line("l1", "ARROZ")])
            await addNewProductPhoto("l1")
            await depara.startDeparaReading(userId, { ...ref(), chave: "l1" }, new Date("2026-12-09T10:00:00Z"))
            expect(await reconcileStaleDeparaReadings(new Date("2026-12-09T10:10:00Z"), userId)).toBe(0)
            expect(await reconcileStaleDeparaReadings(new Date("2026-12-09T10:16:00Z"), userId)).toBe(1)
            expect((await submissionsService.getOpenSubmission(userId, new Date("2026-12-09T10:16:00Z")))!.deparaLeituras[0]).toMatchObject({ status: "erro" })
            readPantrySubmission.mockResolvedValueOnce({ kind: "itens", itens: [review({ nome: "Tarde demais" })] })
            const revisao = ref().revisao
            await runTasks()
            expect(ref().revisao).toBe(revisao)
            expect((await submissionsService.getOpenSubmission(userId, new Date("2026-12-09T10:16:00Z")))!.deparaLeituras[0]).toMatchObject({ status: "erro", item: null })
        })
    })
})
