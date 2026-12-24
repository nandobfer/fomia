import { beforeEach, describe, expect, it, vi } from "vitest"
import type { AiStreamEvent, AiStreamRequest } from "@nandobfer/integracoes/ia/server"

/**
 * Execução do Agente Chef: a resposta recusada pela validação volta ao chef com os motivos (até 2 correções), a reserva
 * assume quando o principal falha e os logs nunca levam o pedido nem a resposta. O prompt marca os indisponíveis e
 * ordena a despensa antes do teto.
 */

const calls: AiStreamRequest[] = []
const answers: AiStreamEvent[][] = []
const logged: unknown[] = []

vi.mock("@nandobfer/integracoes/ia/server", () => ({
    streamAi: async function* (request: AiStreamRequest) {
        calls.push(request)
        for (const event of answers.shift() ?? []) yield event
    },
}))
vi.mock("@/lib/logger", () => {
    const record = (...args: unknown[]) => void logged.push(args)
    const log = { info: record, warn: record, error: record, debug: record }
    return { loggerFor: () => log, logger: log }
})

const { runChef } = await import("@/features/receitas/server/chef")
const { buildChefPantry, buildChefPrompt } = await import("@/features/receitas/agent/prompt")

const done: AiStreamEvent = { type: "done", finishReason: "stop", usage: { inputTokens: 1, outputTokens: 1, totalTokens: 2, costUsd: null }, durationMs: 1 }
const text = (value: string): AiStreamEvent[] => [{ type: "delta", text: value }, done]

const settings = { enabled: true, provider: "gemini", model: "principal", agent: null, variant: null, temperature: null, maxOutputTokens: null, fallbacks: [{ model: "reserva", variant: null }], instrucoes: "Prefira pratos brasileiros.", restricoes: [] }
const despensa = buildChefPantry([
    { _id: "item-arroz", nome: "Arroz", quantidade: 2, embalagem: "pacote", conteudoValor: 1, conteudoUnidade: "kg", validade: null },
    { _id: "item-ovo", nome: "Ovos", quantidade: 0, embalagem: "caixa", conteudoValor: 12, conteudoUnidade: "unidade", validade: null },
])
const SECRET = "MARCADOR-PEDIDO-SECRETO"
const input = {
    userId: "507F1F77BCF86CD799439011",
    generationId: "g1",
    settings,
    tipo: "criar" as const,
    pedido: { texto: SECRET, restricoes: [{ chave: "vegano", rotulo: "Vegano" }], porcoes: 2, slider: 1 as const, priorizarVencimento: false },
    despensa,
    today: "2026-12-13",
}
const valid = JSON.stringify({
    titulo: "Arroz soltinho",
    descricao: "Simples.",
    porcoes: 2,
    tempoPreparoMin: 25,
    ingredientes: [
        { id: "i1", nome: "Arroz", quantidade: 1, medida: "xícara", origem: "despensa", ref: "D1", consumoEmbalagens: 0.2 },
        { id: "i2", nome: "Água", quantidade: 2, medida: "xícaras", origem: "basico" },
        { id: "i3", nome: "Sal", quantidade: null, medida: "a gosto", origem: "basico" },
    ],
    passos: [{ numero: 1, texto: "Cozinhe {i1} em {i2} com {i3} até o líquido evaporar. Solte os grãos com um garfo." }],
    oQueMudou: null,
})
const invalid = valid.replace("com {i3}", `com {i3} e {i9} (cebola) ${SECRET}-RESPOSTA`)

describe("Agente Chef", () => {
    beforeEach(() => {
        calls.length = 0
        answers.length = 0
        logged.length = 0
    })

    it("aceita a primeira resposta válida, com o usuário final e a origem do consumo", async () => {
        answers.push(text(valid))
        const result = await runChef(input)
        expect(result).toMatchObject({ kind: "receita", tentativas: 1, receita: { titulo: "Arroz soltinho" } })
        expect(calls[0]).toMatchObject({ endUser: "507f1f77bcf86cd799439011", consumption: { origin: "agente-chef", subject: "g1" }, title: "Receitas" })
        expect(calls[0]!.instructions).toContain("Prefira pratos brasileiros.")
        expect(calls[0]!.instructions).not.toContain('"usa"')
        expect(calls).toHaveLength(1)
        expect(calls[0]!.instructions).not.toContain("2026")
    })

    it("envia a receita para ajuste sem o usa salvo e recalcula os ids pelo novo preparo", async () => {
        answers.push(text(valid), text(valid.replace('"oQueMudou":null', '"oQueMudou":"Ajustei a ordem."').replace("{i1} em {i2}", "{i2} e {i1}")))
        const original = await runChef(input)
        expect(original.kind).toBe("receita")
        if (original.kind !== "receita") return
        const result = await runChef({ ...input, tipo: "ajustar", ajuste: { receita: original.receita, texto: "Inverta a ordem." } })
        expect(calls[1]!.prompt).toContain("Arroz soltinho")
        expect(calls[1]!.prompt).not.toContain('"usa"')
        expect(result).toMatchObject({ kind: "receita", tentativas: 1, receita: { passos: [{ usa: ["i2", "i1", "i3"] }] } })
    })

    it("recusada, volta ao chef com os motivos e aceita a correção", async () => {
        answers.push(text(invalid), text(valid))
        const result = await runChef(input)
        expect(result).toMatchObject({ kind: "receita", tentativas: 2 })
        expect(calls[1]!.prompt).toContain("Sua resposta anterior foi recusada")
        expect(calls[1]!.prompt).toContain("cita {i9}, que não está na lista")
    })

    it("aceita na segunda correção (terceira tentativa)", async () => {
        answers.push(text("não é JSON"), text(invalid), text(valid))
        expect(await runChef(input)).toMatchObject({ kind: "receita", tentativas: 3 })
    })

    it("esgotadas as 2 correções, devolve erro", async () => {
        answers.push(text(invalid), text(invalid), text(invalid))
        expect(await runChef(input)).toMatchObject({ kind: "erro", tentativas: 3 })
        expect(calls).toHaveLength(3)
    })

    it("a reserva assume quando o principal falha", async () => {
        answers.push([{ type: "error", message: "HTTP 500" }], text(valid))
        expect(await runChef(input)).toMatchObject({ kind: "receita" })
        expect(calls.map((call) => call.model)).toEqual(["principal", "reserva"])
    })

    it("os logs não levam o pedido nem a resposta do modelo", async () => {
        answers.push(text(invalid), text(invalid), text(invalid))
        await runChef(input)
        expect(logged.length).toBeGreaterThan(0)
        expect(JSON.stringify(logged)).not.toContain(SECRET)
        expect(JSON.stringify(logged)).not.toContain("cebola")
    })
})

describe("prompt do chef", () => {
    it("marca os indisponíveis numa seção própria e traz a regra do slider", () => {
        const prompt = buildChefPrompt({ tipo: "criar", pedido: input.pedido, despensa, today: "2026-12-13" })
        expect(prompt).toMatch(/### Disponíveis\n- D1: Arroz/)
        expect(prompt).toMatch(/### Indisponíveis[^\n]*\n- D2: Ovos — em falta/)
        expect(prompt).toContain('"Apenas itens da despensa"')
        expect(prompt).toContain("Restrições e preferências: Vegano")
    })

    it("ordena pelo vencimento antes de aplicar o teto", () => {
        const items = [
            { _id: "a", nome: "Abacate", quantidade: 1, embalagem: "unidade" as const, validade: null },
            { _id: "b", nome: "Banana", quantidade: 1, embalagem: "unidade" as const, validade: "2026-12-20" },
            { _id: "c", nome: "Cenoura", quantidade: 1, embalagem: "unidade" as const, validade: "2026-12-14" },
        ]
        expect(buildChefPantry(items, 2).map((entry) => entry.nome)).toEqual(["Cenoura", "Banana"])
    })
})
