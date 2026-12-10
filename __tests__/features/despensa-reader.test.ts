import { beforeEach, describe, expect, it, vi } from "vitest"
import type { AiStreamEvent, AiStreamRequest } from "@nandobfer/integracoes/ia/server"
import type { AiAgentSettings } from "@nandobfer/integracoes/ia/agents"

/**
 * Leitura pelo Agente de Despensa: as fotos vão como arquivos da mensagem, o usuário final é a pessoa, a reserva
 * assume quando o principal falha e a resposta fora do formato é falha de leitura.
 */

const calls: AiStreamRequest[] = []
const answers: AiStreamEvent[][] = []

vi.mock("@nandobfer/integracoes/ia/server", () => ({
    streamAi: async function* (request: AiStreamRequest) {
        calls.push(request)
        for (const event of answers.shift() ?? []) yield event
    },
}))
vi.mock("@nandobfer/integracoes/storage-s3/server", () => ({
    getFileObject: async (key: string) => ({ body: new Response(new TextEncoder().encode(`bytes:${key}`)).body }),
}))

const { readPantrySubmission, pantryEndUser } = await import("@/features/despensa/server/reader")

const settings: AiAgentSettings = { enabled: true, provider: "gemini", model: "principal", agent: null, variant: null, temperature: null, maxOutputTokens: null, fallbacks: [{ model: "reserva", variant: null }], instrucoes: "" }
const done: AiStreamEvent = { type: "done", finishReason: "stop", usage: { inputTokens: 1, outputTokens: 1, totalTokens: 2, costUsd: null }, durationMs: 1 }
const text = (value: string): AiStreamEvent[] => [{ type: "delta", text: value }, done]
const input = {
    userId: "507F1F77BCF86CD799439011",
    submissionId: "s1",
    texto: "comprei 3 destes",
    fotos: [
        { id: "F1", key: "k/nota.jpg", tipo: "nota" as const, mediaType: "image/jpeg" },
        { id: "F2", key: "k/emb.heic", tipo: "embalagem" as const, mediaType: "image/heic" },
    ],
    despensa: [],
    settings,
}

describe("leitura do envio", () => {
    beforeEach(() => {
        calls.length = 0
        answers.length = 0
    })

    it("manda as fotos como arquivos, com o usuário final normalizado e a origem do consumo", async () => {
        answers.push(text('{"itens":[{"nome":"Arroz","quantidade":2,"embalagem":"pacote","conteudoValor":5,"conteudoUnidade":"kg","fotos":["F2","F1"]}]}'))
        const result = await readPantrySubmission(input)
        expect(result).toMatchObject({ kind: "itens", itens: [expect.objectContaining({ nome: "Arroz", fotos: ["F2"] })] })
        expect(calls[0]).toMatchObject({ provider: "gemini", model: "principal", endUser: "507f1f77bcf86cd799439011", consumption: { origin: "agente-de-despensa", subject: "s1" } })
        expect(calls[0]!.files?.map((file) => file.mediaType)).toEqual(["image/jpeg", "image/heic"])
        expect(new TextDecoder().decode(calls[0]!.files![1]!.data)).toBe("bytes:k/emb.heic")
        expect(calls[0]!.prompt).toContain("2º arquivo = F2 (embalagem)")
    })

    it("o identificador do usuário final é o mesmo com caixa ou espaços diferentes", () => {
        expect(pantryEndUser(" ABC ")).toBe(pantryEndUser("abc"))
    })

    it("a reserva assume quando o principal falha", async () => {
        answers.push([{ type: "error", message: "HTTP 500" }], text('{"itens":[{"nome":"Leite","quantidade":1,"embalagem":"caixa","conteudoValor":1,"conteudoUnidade":"l"}]}'))
        const result = await readPantrySubmission(input)
        expect(calls.map((call) => call.model)).toEqual(["principal", "reserva"])
        expect(result).toMatchObject({ kind: "itens" })
    })

    it("nenhum item identificado", async () => {
        answers.push(text('{"itens":[]}'))
        expect(await readPantrySubmission(input)).toEqual({ kind: "vazio" })
    })

    it("resposta fora do formato é falha de leitura", async () => {
        answers.push(text('{"itens":[{"nome":"Arroz","quantidade":2,"unidade":"kg"}]}'))
        expect(await readPantrySubmission(input)).toMatchObject({ kind: "erro" })
    })

    it("todos os modelos falharam: erro", async () => {
        answers.push([{ type: "error", message: "x" }], [{ type: "error", message: "y" }])
        expect(await readPantrySubmission(input)).toMatchObject({ kind: "erro" })
    })
})
