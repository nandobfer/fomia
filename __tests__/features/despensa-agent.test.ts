import { describe, expect, it } from "vitest"
import { InvalidAgentAnswerError, readAgentAnswer, readNotaAnswer } from "@/features/despensa/agent/answer"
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

    it("pede embalagens × conteúdo de uma embalagem, sem converter para a medida total", () => {
        const text = buildPantryInstructions("")
        expect(text).not.toContain("vira 10 kg")
        expect(text).not.toContain("medida útil")
        expect(text).toContain('"quantidade" = NÚMERO DE EMBALAGENS')
        expect(text).toContain("unidade, pacote, caixa, lata, garrafa, pote, saco, sache, frasco, bandeja, granel")
        expect(text).toContain("mg, g, kg, ml, l, unidade")
        expect(text).toContain('"2 pacotes de arroz 5 kg" = quantidade 2, embalagem "pacote", conteúdo 5 kg')
        expect(text).toContain('"1 caixa de 20 mg" = 1, "caixa", 20 mg')
        expect(text).toContain('"embalagem": "pacote"')
        expect(text).toContain('"conteudoUnidade": "kg" | null')
    })

    it("a despensa vai com a embalagem de cada item", () => {
        const prompt = buildPantryPrompt({
            texto: "",
            fotos: [],
            despensa: [
                { nome: "Arroz branco", categorias: [], embalagem: { embalagem: "pacote", conteudoValor: 5, conteudoUnidade: "kg" }, updatedAt: new Date("2026-01-01") },
                { nome: "Ovos", categorias: [], embalagem: null, updatedAt: new Date("2026-01-02") },
            ],
        })
        expect(prompt).toContain("Itens que a pessoa já tem (para manter os mesmos nomes e embalagens): Arroz branco (pacote de 5 kg), Ovos")
    })

    it("rotula as fotos pela ordem dos arquivos e avisa quando não há nota", () => {
        const prompt = buildPantryPrompt({ texto: "comprei 3 destes", fotos: [{ id: "F1", tipo: "embalagem" }], despensa: [] })
        expect(prompt).toContain("1º arquivo = F1 (embalagem)")
        expect(prompt).toContain("Não há nota fiscal neste envio.")
        expect(prompt).toContain("comprei 3 destes")
        expect(prompt).not.toContain("UM mesmo produto")
    })

    it("instruções por tipo: produto pede UM item com o rótulo e a validade; nota pede a linha impressa; texto, nenhuma das duas", () => {
        const produto = buildPantryInstructions("", "produto")
        expect(produto).toContain("Devolva no máximo UM item")
        expect(produto).toContain("validade")
        expect(produto).not.toContain("descricaoNota")
        const nota = buildPantryInstructions("Extra.", "nota")
        expect(nota).toContain('"descricaoNota"')
        expect(nota).toContain('"valorTotal"')
        expect(nota.trim().endsWith("Extra.")).toBe(true)
        const texto = buildPantryInstructions("")
        expect(texto).not.toContain("Devolva no máximo UM item")
        expect(texto).not.toContain('"descricaoNota"')
    })

    it("produto novo de um item da nota: a linha impressa vai no prompt, o nome vem do rótulo", () => {
        expect(buildPantryPrompt({ texto: "", fotos: [{ id: "F1", tipo: "embalagem" }], despensa: [], descricaoNota: "LEITE COND MOCA" })).toContain('Este produto aparece na nota fiscal como "LEITE COND MOCA". Use o nome lido no rótulo.')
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
        const text = '```json\n{"itens":[{"nome":"Arroz","quantidade":2,"embalagem":"pacote","conteudoValor":5,"conteudoUnidade":"kg","marca":"","codigoBarras":"789 1","fotos":["F2","F9","F2"],"nutricional":{"proteinasG":7}}]}\n```'
        const [item] = readAgentAnswer(text, ["F2"], key)
        expect(item).toMatchObject({ nome: "Arroz", quantidade: 2, embalagem: "pacote", conteudoValor: 5, conteudoUnidade: "kg", marca: null, codigoBarras: "7891", fotos: ["F2"], foraDaNota: false, categorias: [] })
        expect(item!.nutricional.proteinasG).toBe(7)
        expect(item!.nutricional.sodioMg).toBeNull()
    })

    it("item com mais de 50 fotos válidas abre a conferência com todas", () => {
        const ids = Array.from({ length: 60 }, (_, i) => `F${i}`)
        const [item] = readAgentAnswer(JSON.stringify({ itens: [{ nome: "Café", quantidade: 1, embalagem: "unidade", fotos: ids }] }), ids, key)
        expect(item!.fotos).toHaveLength(60)
    })

    it("quantidade pequena positiva não vira zero", () => {
        const [item] = readAgentAnswer('{"itens":[{"nome":"Sal","quantidade":0.0004,"embalagem":"pacote","conteudoValor":0.0004,"conteudoUnidade":"kg"}]}', [], key)
        expect(item!.quantidade).toBe(0.0004)
        expect(item!.conteudoValor).toBe(0.0004)
    })

    it("1 caixa de 20 mg fica 1 caixa de 20 mg (sem achatar)", () => {
        const [item] = readAgentAnswer('{"itens":[{"nome":"Vitamina C","quantidade":1,"embalagem":"caixa","conteudoValor":20,"conteudoUnidade":"mg"}]}', [], key)
        expect(item).toMatchObject({ quantidade: 1, embalagem: "caixa", conteudoValor: 20, conteudoUnidade: "mg" })
    })

    it("conteúdo pela metade vira vazio (a pessoa completa na conferência)", () => {
        const [semUnidade, semValor] = readAgentAnswer('{"itens":[{"nome":"Arroz","quantidade":1,"embalagem":"pacote","conteudoValor":5},{"nome":"Feijão","quantidade":1,"embalagem":"pacote","conteudoUnidade":"kg","conteudoValor":null}]}', [], key)
        expect(semUnidade).toMatchObject({ conteudoValor: null, conteudoUnidade: null })
        expect(semValor).toMatchObject({ conteudoValor: null, conteudoUnidade: null })
    })

    it("validade só no formato AAAA-MM-DD e válida; o resto vira null", () => {
        const [ok, ruim, invalida] = readAgentAnswer('{"itens":[{"nome":"A","quantidade":1,"embalagem":"pacote","validade":"2027-03-31"},{"nome":"B","quantidade":1,"embalagem":"pacote","validade":"31/03/2027"},{"nome":"C","quantidade":1,"embalagem":"pacote","validade":"2027-02-30"}]}', [], key)
        expect([ok!.validade, ruim!.validade, invalida!.validade]).toEqual(["2027-03-31", null, null])
    })

    it("nota: cada item traz a linha impressa (descrição, código, quantidade, unidade e valor) e sem fotos", () => {
        const [linha, semDescricao] = readNotaAnswer('{"itens":[{"nome":"Leite integral","quantidade":2,"embalagem":"caixa","conteudoValor":1,"conteudoUnidade":"l","descricaoNota":"LEITE INT PIRACANJUBA 1L","codigoNota":"7891000100103","quantidadeNota":2,"unidadeNota":"UN","valorTotal":9.98,"fotos":["F1"]},{"nome":"Banana","quantidade":1,"embalagem":"granel","conteudoValor":1.2,"conteudoUnidade":"kg"}]}', key)
        expect(linha).toMatchObject({ descricao: "LEITE INT PIRACANJUBA 1L", codigo: "7891000100103", quantidadeNota: 2, unidadeNota: "UN", valor: 9.98, item: { nome: "Leite integral", quantidade: 2, fotos: [] } })
        expect(linha!.chave).toBe(linha!.item.chave)
        expect(semDescricao).toMatchObject({ descricao: "Banana", codigo: null, quantidadeNota: null, valor: null })
    })

    it("lista vazia é 'nenhum item'", () => {
        expect(readAgentAnswer('{"itens": []}', [], key)).toEqual([])
    })

    it("fora do formato é falha de leitura", () => {
        expect(() => readAgentAnswer("não sei", [], key)).toThrow(InvalidAgentAnswerError)
        // Formato antigo (unidade no lugar da embalagem) e tipo fora da lista.
        expect(() => readAgentAnswer('{"itens":[{"nome":"Arroz","quantidade":10,"unidade":"kg"}]}', [], key)).toThrow(InvalidAgentAnswerError)
        expect(() => readAgentAnswer('{"itens":[{"nome":"Arroz","quantidade":1,"embalagem":"kg"}]}', [], key)).toThrow(InvalidAgentAnswerError)
        expect(() => readAgentAnswer('{"itens":[{"nome":"Arroz","quantidade":0,"embalagem":"pacote"}]}', [], key)).toThrow(InvalidAgentAnswerError)
        expect(() => readAgentAnswer('{"itens":[{"nome":"Arroz","quantidade":1,"embalagem":"pacote","conteudoValor":1,"conteudoUnidade":"lb"}]}', [], key)).toThrow(InvalidAgentAnswerError)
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
