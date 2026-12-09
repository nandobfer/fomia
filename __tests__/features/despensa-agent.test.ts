import { describe, expect, it } from "vitest"
import { InvalidAgentAnswerError, readAgentAnswer } from "@/features/despensa/agent/answer"
import { modelReadsImages } from "@/features/despensa/agent/definition"
import { buildPantryInstructions, buildPantryPrompt, recentPantryItems } from "@/features/despensa/agent/prompt"

/** Prompt do Agente de Despensa, leitura da resposta e a regra de modalidade dos modelos. */

let counter = 0
const key = () => `k${++counter}`

describe("prompt do Agente de Despensa", () => {
    it("traz as regras da nota fiscal como fonte de verdade e as instruções extras no fim", () => {
        const text = buildPantryInstructions("Use categorias no plural.")
        expect(text).toContain("A nota fiscal é a fonte de verdade para o NOME e a QUANTIDADE")
        expect(text).toContain("não muda o nome nem a quantidade que vieram da nota")
        expect(text).toContain('"foraDaNota": true')
        expect(text).toContain("NUNCA invente")
        expect(text.trim().endsWith("Use categorias no plural.")).toBe(true)
    })

    it("rotula as fotos pela ordem dos arquivos e avisa quando não há nota", () => {
        const prompt = buildPantryPrompt({ texto: "comprei 3 destes", fotos: [{ id: "F1", tipo: "embalagem" }], despensa: [] })
        expect(prompt).toContain("1º arquivo = F1 (embalagem)")
        expect(prompt).toContain("Não há nota fiscal neste envio.")
        expect(prompt).toContain("comprei 3 destes")
    })

    it("as categorias aparecem do item mais recente primeiro", () => {
        const prompt = buildPantryPrompt({
            texto: "",
            fotos: [],
            despensa: [
                { nome: "Antigo", categorias: ["Velha"], updatedAt: new Date("2026-01-01") },
                { nome: "Novo", categorias: ["Nova"], updatedAt: new Date("2026-12-01") },
            ],
        })
        expect(prompt).toContain("Categorias que a pessoa já usa: Nova, Velha")
    })

    it("o teto corta os mais antigos e devolve em ordem cronológica", () => {
        const items = Array.from({ length: 5 }, (_, i) => ({ nome: `i${i}`, updatedAt: new Date(2026, 0, i + 1) }))
        expect(recentPantryItems(items, 2).map((item) => item.nome)).toEqual(["i3", "i4"])
    })
})

describe("resposta do agente", () => {
    it("lê o JSON (com cercas) e vira itens da conferência só com fotos de embalagem do envio", () => {
        const text = '```json\n{"itens":[{"nome":"Arroz","quantidade":10,"unidade":"kg","marca":"","codigoBarras":"789 1","fotos":["F2","F9","F2"],"nutricional":{"proteinasG":7}}]}\n```'
        const [item] = readAgentAnswer(text, ["F2"], key)
        expect(item).toMatchObject({ nome: "Arroz", quantidade: 10, unidade: "kg", marca: null, codigoBarras: "7891", fotos: ["F2"], foraDaNota: false, categorias: [] })
        expect(item!.nutricional.proteinasG).toBe(7)
        expect(item!.nutricional.sodioMg).toBeNull()
    })

    it("item com mais de 50 fotos válidas abre a conferência com todas", () => {
        const ids = Array.from({ length: 60 }, (_, i) => `F${i}`)
        const [item] = readAgentAnswer(JSON.stringify({ itens: [{ nome: "Café", quantidade: 1, unidade: "unidade", fotos: ids }] }), ids, key)
        expect(item!.fotos).toHaveLength(60)
    })

    it("quantidade pequena positiva não vira zero", () => {
        const [item] = readAgentAnswer('{"itens":[{"nome":"Sal","quantidade":0.0004,"unidade":"kg"}]}', [], key)
        expect(item!.quantidade).toBe(0.0004)
    })

    it("lista vazia é 'nenhum item'", () => {
        expect(readAgentAnswer('{"itens": []}', [], key)).toEqual([])
    })

    it("fora do formato é falha de leitura", () => {
        expect(() => readAgentAnswer("não sei", [], key)).toThrow(InvalidAgentAnswerError)
        expect(() => readAgentAnswer('{"itens":[{"nome":"Arroz","quantidade":1,"unidade":"pacote"}]}', [], key)).toThrow(InvalidAgentAnswerError)
        expect(() => readAgentAnswer('{"itens":[{"nome":"Arroz","quantidade":0,"unidade":"kg"}]}', [], key)).toThrow(InvalidAgentAnswerError)
    })
})

describe("modalidade do modelo", () => {
    it("lê imagem, não lê ou não se sabe", () => {
        expect(modelReadsImages(["text", "image/png"])).toBe(true)
        expect(modelReadsImages(["text", "image"])).toBe(true)
        expect(modelReadsImages(["text"])).toBe(false)
        expect(modelReadsImages(undefined)).toBeNull()
        expect(modelReadsImages([])).toBeNull()
    })
})
