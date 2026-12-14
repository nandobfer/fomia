import { describe, expect, it } from "vitest"
import { basicOf } from "@/features/receitas/basics"
import { planCookDiscount, suggestedDiscounts } from "@/features/receitas/cook-plan"
import { daysUntil, expiryLabel, isExpired, todayIso } from "@/features/receitas/expiry"
import { formatIngredientAmount, formatPrepTime } from "@/features/receitas/format"
import { validateChefAnswer, type ChefPantryEntry, type ValidationContext } from "@/features/receitas/validation"
import { isTermCovered, mentionedTerms } from "@/features/receitas/vocabulary"

/** Regras puras da receita: a resposta do chef validada antes de gravar, os básicos, o vocabulário e o vencimento. */

const TODAY = "2026-12-13"
const pantry: ChefPantryEntry[] = [
    { ref: "D1", itemId: "item-arroz", nome: "Arroz branco", quantidade: 2, embalagem: "pacote", conteudoValor: 1, conteudoUnidade: "kg", validade: null },
    { ref: "D2", itemId: "item-frango", nome: "Peito de frango", quantidade: 1, embalagem: "bandeja", conteudoValor: 1, conteudoUnidade: "kg", validade: "2026-12-15" },
    { ref: "D3", itemId: "item-leite", nome: "Leite integral", quantidade: 0, embalagem: "caixa", conteudoValor: 1, conteudoUnidade: "l", validade: null },
    { ref: "D4", itemId: "item-iogurte", nome: "Iogurte natural", quantidade: 3, embalagem: "pote", conteudoValor: 170, conteudoUnidade: "g", validade: "2026-12-10" },
]
const ctx = (over: Partial<ValidationContext> = {}): ValidationContext => ({ tipo: "criar", porcoes: 2, slider: 1, despensa: pantry, today: TODAY, ...over })

const answer = (over: Record<string, unknown> = {}) => ({
    titulo: "Arroz com frango",
    descricao: "Prato único e rápido.",
    porcoes: 2,
    tempoPreparoMin: 35,
    ingredientes: [
        { id: "i1", nome: "Arroz branco", quantidade: 1, medida: "xícara", origem: "despensa", ref: "D1", consumoEmbalagens: 0.2 },
        { id: "i2", nome: "Peito de frango", quantidade: 300, medida: "g", origem: "despensa", ref: "D2", consumoEmbalagens: 0.3 },
        { id: "i3", nome: "Sal", quantidade: null, medida: "a gosto", origem: "basico" },
        { id: "i4", nome: "Água", quantidade: 2, medida: "xícaras", origem: "basico" },
    ],
    passos: [
        { numero: 1, texto: "Tempere {i2} em cubos com {i3}.", usa: ["i2", "i3"] },
        { numero: 2, texto: "Junte {i1} e {i4} e cozinhe por 20 minutos.", usa: ["i1", "i4"] },
    ],
    oQueMudou: null,
    ...over,
})

const problems = (raw: unknown, context = ctx()) => {
    const result = validateChefAnswer(raw, context)
    return result.ok ? [] : result.problemas
}

describe("validação da resposta do chef", () => {
    it("aceita uma receita válida, liga os ingredientes da despensa aos itens e escreve o preparo com os nomes", () => {
        const result = validateChefAnswer(answer(), ctx())
        expect(result.ok).toBe(true)
        if (!result.ok) return
        const frango = result.receita.ingredientes.find((row) => row.id === "i2")!
        expect(frango).toMatchObject({ origem: "despensa", itemId: "item-frango", nomeItem: "Peito de frango", consumoEmbalagens: 0.3, embalagem: "bandeja", validade: "2026-12-15" })
        expect(result.receita.ingredientes.find((row) => row.id === "i3")!.origem).toBe("basico")
        expect(result.receita.passos[0]).toEqual({ numero: 1, texto: "Tempere peito de frango em cubos com sal.", usa: ["i2", "i3"] })
        expect(result.receita.passos[1]!.texto).toBe("Junte arroz branco e água e cozinhe por 20 minutos.")
    })

    it("recusa a resposta fora do formato", () => {
        expect(problems({ titulo: "x" })[0]).toMatch(/formato JSON/)
        expect(problems("texto solto")[0]).toMatch(/formato JSON/)
    })

    it("exige quantidade e medida; só 'a gosto' dispensa o número", () => {
        const semQuantidade = answer()
        semQuantidade.ingredientes[3] = { id: "i4", nome: "Água", medida: "xícaras", origem: "basico" } as never
        expect(problems(semQuantidade)[0]).toMatch(/ingredientes\.3\.quantidade/)
        const semMedida = answer()
        semMedida.ingredientes[3] = { id: "i4", nome: "Água", quantidade: 2, medida: " ", origem: "basico" }
        expect(problems(semMedida)[0]).toMatch(/ingredientes\.3\.medida/)
        const nulaSemGosto = answer()
        nulaSemGosto.ingredientes[3] = { id: "i4", nome: "Água", quantidade: null, medida: "xícaras", origem: "basico" }
        expect(problems(nulaSemGosto)[0]).toMatch(/ingredientes\.3\.quantidade/)
        expect(validateChefAnswer(answer(), ctx()).ok).toBe(true)
    })

    it("recusa ingrediente escrito por extenso no preparo: fora da lista (cebola, água, pistache) ou sem a referência", () => {
        const semAgua = answer({
            ingredientes: answer().ingredientes.filter((row) => row.id !== "i4"),
            passos: [
                { numero: 1, texto: "Refogue a cebola e tempere {i2} com {i3}.", usa: ["i2", "i3"] },
                { numero: 2, texto: "Junte {i1}, cubra com água e finalize com pistache.", usa: ["i1"] },
            ],
        })
        const list = problems(semAgua)
        expect(list.some((text) => text.includes('passo 1 cita "cebola"'))).toBe(true)
        expect(list.some((text) => text.includes('passo 2 cita "agua"'))).toBe(true)
        expect(list.some((text) => text.includes('passo 2 cita "pistache"'))).toBe(true)

        const porExtenso = answer({ passos: [{ numero: 1, texto: "Tempere o frango com {i3}.", usa: ["i3"] }, answer().passos[1]] })
        expect(problems(porExtenso).some((text) => text.includes('escreve "frango" por extenso'))).toBe(true)
    })

    it("recusa referência inexistente, `usa` que contradiz o texto e ingrediente sem uso", () => {
        const list = problems(answer({ passos: [{ numero: 1, texto: "Tempere {i2} com {i3} e {i9}." }, { numero: 2, texto: "Cozinhe com {i4}.", usa: ["i4", "i1"] }] }))
        expect(list.some((text) => text.includes("{i9}"))).toBe(true)
        expect(list.some((text) => text.includes('passo 2 declara em "usa"'))).toBe(true)
        expect(list.some((text) => text.includes('"Arroz branco" está na lista mas não é usado'))).toBe(true)
    })

    it("recusa passos fora de ordem e ids repetidos", () => {
        const list = problems(answer({ passos: [{ ...answer().passos[0]!, numero: 2 }, { ...answer().passos[1]!, numero: 1 }] }))
        expect(list.some((text) => text.includes("numerados em ordem"))).toBe(true)
        const ids = answer()
        ids.ingredientes[3] = { ...ids.ingredientes[3]!, id: "i3" }
        expect(problems(ids).some((text) => text.includes('"i3" está repetido'))).toBe(true)
    })

    it("um básico vindo como compra vira básico; outro nome como básico é recusado", () => {
        const base = answer()
        base.ingredientes[3] = { id: "i4", nome: "Água filtrada", quantidade: 2, medida: "xícaras", origem: "comprar" }
        const result = validateChefAnswer(base, ctx())
        expect(result.ok && result.receita.ingredientes.find((row) => row.id === "i4")!.origem).toBe("basico")

        const azeite = answer()
        azeite.ingredientes.push({ id: "i5", nome: "Azeite", quantidade: 1, medida: "colher de sopa", origem: "basico" })
        azeite.passos[0] = { ...azeite.passos[0]!, texto: "Tempere {i2} com {i3} e {i5}.", usa: ["i2", "i3", "i5"] }
        expect(problems(azeite).some((text) => text.includes('"Azeite" não é um dos básicos'))).toBe(true)
    })

    it("recusa vínculo inexistente, item em falta e item vencido", () => {
        const base = answer()
        base.ingredientes.push(
            { id: "i5", nome: "Leite integral", quantidade: 100, medida: "ml", origem: "despensa", ref: "D3", consumoEmbalagens: 0.1 },
            { id: "i6", nome: "Iogurte natural", quantidade: 1, medida: "pote", origem: "despensa", ref: "D4", consumoEmbalagens: 1 },
            { id: "i7", nome: "Ervilha", quantidade: 50, medida: "g", origem: "despensa", ref: "D9", consumoEmbalagens: 0.2 },
        )
        base.passos[1] = { ...base.passos[1]!, texto: "Junte {i1}, {i4}, {i5}, {i6} e {i7}.", usa: ["i1", "i4", "i5", "i6", "i7"] }
        const list = problems(base)
        expect(list.some((text) => text.includes("em falta"))).toBe(true)
        expect(list.some((text) => text.includes("vencido"))).toBe(true)
        expect(list.some((text) => text.includes('"D9" não existe'))).toBe(true)
    })

    it("recusa ingrediente fora da lista e fora do vocabulário no texto livre (queijo ralado, wasabi)", () => {
        const base = answer({ passos: [answer().passos[0], { numero: 2, texto: "Junte {i1} e {i4}, cozinhe por 20 minutos e finalize com queijo ralado e wasabi.", usa: ["i1", "i4"] }] })
        const list = problems(base)
        expect(list.some((text) => text.includes('passo 2 usa a palavra "queijo"'))).toBe(true)
        expect(list.some((text) => text.includes('passo 2 usa a palavra "wasabi"'))).toBe(true)
    })

    it("preparação que também é insumo (caldo, molho): sem estar produzida na receita é recusada; produzida e citada depois, passa", () => {
        const insumo = answer({ passos: [answer().passos[0], { numero: 2, texto: "Cozinhe {i1} com {i4} e adicione caldo.", usa: ["i1", "i4"] }] })
        expect(problems(insumo).some((text) => text.includes('passo 2 cita "caldo" como insumo'))).toBe(true)
        const acrescentado = answer({ passos: [answer().passos[0], { numero: 2, texto: "Cozinhe {i1} com {i4} e junte um caldo.", usa: ["i1", "i4"] }] })
        expect(problems(acrescentado).some((text) => text.includes('cita "caldo" como insumo'))).toBe(true)
        const adverbio = answer({ passos: [answer().passos[0], { numero: 2, texto: "Cozinhe {i1} com {i4} e junte também um caldo.", usa: ["i1", "i4"] }] })
        expect(problems(adverbio).some((text) => text.includes('cita "caldo" como insumo'))).toBe(true)
        // "Vire" (despejar) um caldo pronto, numa frase sem ingrediente referenciado: é insumo.
        const pronto = answer({ passos: [answer().passos[0], { numero: 2, texto: "Cozinhe {i1} com {i4}. Vire um caldo pronto na panela.", usa: ["i1", "i4"] }] })
        expect(problems(pronto).some((text) => text.includes('cita "caldo" como insumo'))).toBe(true)
        // Gerúndio com "já pronto" na mesma frase dos ingredientes: insumo.
        const gerundio = answer({ passos: [answer().passos[0], { numero: 2, texto: "Cozinhe {i1} com {i4}, virando um caldo já pronto na panela.", usa: ["i1", "i4"] }] })
        expect(problems(gerundio).some((text) => text.includes('cita "caldo" como insumo'))).toBe(true)
        const jaPronto = answer({ passos: [answer().passos[0], { numero: 2, texto: "Cozinhe {i1} com {i4} até formar um caldo já pronto.", usa: ["i1", "i4"] }] })
        expect(problems(jaPronto).some((text) => text.includes('cita "caldo" como insumo'))).toBe(true)
        // "Pronto" entre vírgulas continua marcando o caldo como comprado.
        const virgulas = answer({ passos: [answer().passos[0], { numero: 2, texto: "Cozinhe {i1} com {i4} até virar um caldo, pronto, da jarra na panela.", usa: ["i1", "i4"] }] })
        expect(problems(virgulas).some((text) => text.includes('cita "caldo" como insumo'))).toBe(true)
        // Ponto que encerra a frase separa a formação dos ingredientes: insumo.
        const outraFrase = answer({ passos: [answer().passos[0], { numero: 2, texto: "Cozinhe {i1} com {i4}. Deixe até formar um caldo.", usa: ["i1", "i4"] }] })
        expect(problems(outraFrase).some((text) => text.includes('cita "caldo" como insumo'))).toBe(true)
        const semProduzir = answer({ passos: [answer().passos[0], { numero: 2, texto: "Cozinhe {i1} com {i4} e regue com o molho.", usa: ["i1", "i4"] }] })
        expect(problems(semProduzir).some((text) => text.includes('cita "molho" como insumo'))).toBe(true)

        const produzido = answer({
            passos: [
                // Duração decimal: o ponto entre algarismos não separa a frase.
                { numero: 1, texto: "Cozinhe {i2} em {i4} com {i3} por 12.5 minutos até formar um caldo.", usa: ["i2", "i4", "i3"] },
                { numero: 2, texto: "Junte {i1} ao caldo e cozinhe por 20 minutos.", usa: ["i1"] },
            ],
        })
        expect(problems(produzido)).toEqual([])
        // Transformação legítima: "bata {i1} com {i2} até virar uma massa".
        const massa = answer({
            passos: [
                { numero: 1, texto: "Bata {i1} com {i4} até virar uma massa.", usa: ["i1", "i4"] },
                { numero: 2, texto: "Tempere {i2} com {i3} e cubra com a massa.", usa: ["i2", "i3"] },
            ],
        })
        expect(problems(massa)).toEqual([])
    })

    it("cada formação anunciada no prompt passa na validação completa (até formar, até virar, até obter; com 'até ficar pronto')", () => {
        for (const verbo of ["formar", "virar", "obter"]) {
            const base = answer({
                passos: [
                    { numero: 1, texto: `Cozinhe {i2} em {i4} com {i3} até ${verbo} um caldo, até ficar pronto.`, usa: ["i2", "i4", "i3"] },
                    { numero: 2, texto: "Junte {i1} ao caldo e cozinhe por 20 minutos.", usa: ["i1"] },
                ],
            })
            expect({ verbo, problemas: problems(base) }).toEqual({ verbo, problemas: [] })
        }
    })

    it("'pronto' como ponto do preparo numa ação posterior passa; como qualificativo do caldo, entre vírgulas, é insumo", () => {
        const ponto = answer({
            passos: [
                { numero: 1, texto: "Cozinhe {i2} em {i4} com {i3} até formar um caldo, reserve e use quando estiver pronto.", usa: ["i2", "i4", "i3"] },
                { numero: 2, texto: "Junte {i1} ao caldo e cozinhe por 20 minutos.", usa: ["i1"] },
            ],
        })
        expect(problems(ponto)).toEqual([])
        const servir = answer({
            passos: [
                { numero: 1, texto: "Cozinhe {i2} em {i4} com {i3} até formar um caldo, imediatamente pronto para servir.", usa: ["i2", "i4", "i3"] },
                { numero: 2, texto: "Junte {i1} ao caldo e cozinhe por 20 minutos.", usa: ["i1"] },
            ],
        })
        expect(problems(servir)).toEqual([])
        const jarra = answer({ passos: [answer().passos[0], { numero: 2, texto: "Cozinhe {i1} com {i4} até virar um caldo já pronto para usar da jarra na panela.", usa: ["i1", "i4"] }] })
        expect(problems(jarra).some((text) => text.includes('cita "caldo" como insumo'))).toBe(true)
        const jaServir = answer({ passos: [answer().passos[0], { numero: 2, texto: "Cozinhe {i1} com {i4} até virar um caldo já pronto para servir.", usa: ["i1", "i4"] }] })
        expect(problems(jaServir).some((text) => text.includes('cita "caldo" como insumo'))).toBe(true)
        const comprado = answer({ passos: [answer().passos[0], { numero: 2, texto: "Cozinhe {i1} com {i4} até virar um caldo, pronto, da jarra na panela.", usa: ["i1", "i4"] }] })
        expect(problems(comprado).some((text) => text.includes('cita "caldo" como insumo'))).toBe(true)
        // Advérbio de intensidade entre o caldo e o "pronto" não esconde o insumo.
        const intensidade = answer({ passos: [answer().passos[0], { numero: 2, texto: "Cozinhe {i1} com {i4} até virar um caldo, completamente pronto, da jarra na panela.", usa: ["i1", "i4"] }] })
        expect(problems(intensidade).some((text) => text.includes('cita "caldo" como insumo'))).toBe(true)
    })

    it("o texto livre de preparo comum passa (verbos, utensílios, tempo, temperatura e ponto)", () => {
        const base = answer({
            passos: [
                { numero: 1, texto: "Aqueça uma frigideira antiaderente em fogo médio e doure {i2} em cubos com {i3}, mexendo sempre, por cerca de 8 minutos.", usa: ["i2", "i3"] },
                { numero: 2, texto: "Junte {i1} e {i4}, tampe e deixe cozinhar em fogo baixo até secar. Leve ao forno a 180 °C sobre papel-manteiga e sirva quente.", usa: ["i1", "i4"] },
            ],
        })
        expect(problems(base)).toEqual([])
    })

    it("recusa vínculo com outro produto e aceita uma variação legítima do nome", () => {
        const outro = answer()
        outro.ingredientes[0] = { id: "i1", nome: "Cebola", quantidade: 1, medida: "unidade", origem: "despensa", ref: "D1", consumoEmbalagens: 0.1 }
        expect(problems(outro).some((text) => text.includes('"Cebola" está ligado a D1 (Arroz branco), que é outro produto'))).toBe(true)

        const variacao = answer()
        variacao.ingredientes[1] = { ...variacao.ingredientes[1]!, nome: "Frango desfiado" }
        const result = validateChefAnswer(variacao, ctx())
        expect(result.ok).toBe(true)
        // Nome canônico: a receita mostra o item vinculado.
        expect(result.ok && result.receita.ingredientes.find((row) => row.id === "i2")!.nome).toBe("Peito de frango")
        expect(result.ok && result.receita.passos[0]!.texto).toBe("Tempere peito de frango em cubos com sal.")
    })

    it("recusa nomes parecidos de produtos diferentes (farinha de mandioca ↔ farinha de trigo, leite de coco ↔ leite integral)", () => {
        const despensa = [
            ...pantry,
            { ref: "D5", itemId: "item-trigo", nome: "Farinha de trigo", quantidade: 1, embalagem: "pacote" as const, conteudoValor: 500, conteudoUnidade: "g" as const, validade: null },
            { ref: "D6", itemId: "item-leite", nome: "Leite integral", quantidade: 2, embalagem: "caixa" as const, conteudoValor: 1, conteudoUnidade: "l" as const, validade: null },
        ]
        const withIngredient = (ingredient: Record<string, unknown>) => {
            const base = answer()
            base.ingredientes.push(ingredient as never)
            base.passos[1] = { ...base.passos[1]!, texto: "Junte {i1}, {i4} e {i5}.", usa: ["i1", "i4", "i5"] }
            return problems(base, ctx({ despensa }))
        }
        expect(withIngredient({ id: "i5", nome: "Farinha de mandioca", quantidade: 100, medida: "g", origem: "despensa", ref: "D5", consumoEmbalagens: 0.2 }).some((text) => text.includes("que é outro produto"))).toBe(true)
        expect(withIngredient({ id: "i5", nome: "Leite de coco", quantidade: 200, medida: "ml", origem: "despensa", ref: "D6", consumoEmbalagens: 0.2 }).some((text) => text.includes("que é outro produto"))).toBe(true)
        expect(withIngredient({ id: "i5", nome: "Farinha", quantidade: 100, medida: "g", origem: "despensa", ref: "D5", consumoEmbalagens: 0.2 })).toEqual([])
        // Qualificador que muda o produto: "Leite sem lactose" não liga a "Leite integral"; "Leite" e "Leite integral" ligam.
        expect(withIngredient({ id: "i5", nome: "Leite sem lactose", quantidade: 200, medida: "ml", origem: "despensa", ref: "D6", consumoEmbalagens: 0.2 }).some((text) => text.includes("que é outro produto"))).toBe(true)
        expect(withIngredient({ id: "i5", nome: "Leite", quantidade: 200, medida: "ml", origem: "despensa", ref: "D6", consumoEmbalagens: 0.2 })).toEqual([])
        // Desnatado ≠ semidesnatado, nos dois sentidos.
        const skim = [...despensa, { ref: "D7", itemId: "item-semi", nome: "Leite semidesnatado", quantidade: 1, embalagem: "caixa" as const, conteudoValor: 1, conteudoUnidade: "l" as const, validade: null }, { ref: "D8", itemId: "item-desn", nome: "Leite desnatado", quantidade: 1, embalagem: "caixa" as const, conteudoValor: 1, conteudoUnidade: "l" as const, validade: null }]
        const link = (nome: string, ref: string) => {
            const base = answer()
            base.ingredientes.push({ id: "i5", nome, quantidade: 200, medida: "ml", origem: "despensa", ref, consumoEmbalagens: 0.2 })
            base.passos[1] = { ...base.passos[1]!, texto: "Junte {i1}, {i4} e {i5}.", usa: ["i1", "i4", "i5"] }
            return problems(base, ctx({ despensa: skim }))
        }
        expect(link("Leite desnatado", "D7").some((text) => text.includes("que é outro produto"))).toBe(true)
        expect(link("Leite semi-desnatado", "D8").some((text) => text.includes("que é outro produto"))).toBe(true)
        expect(link("Leite semi desnatado", "D7")).toEqual([])
        expect(link("Leite parcialmente desnatado", "D7")).toEqual([])
        expect(link("Leite parcialmente desnatado", "D8").some((text) => text.includes("que é outro produto"))).toBe(true)
        const partial = [...skim, { ref: "D9", itemId: "item-parc", nome: "Leite parcialmente desnatado", quantidade: 1, embalagem: "caixa" as const, conteudoValor: 1, conteudoUnidade: "l" as const, validade: null }]
        const linkPartial = (nome: string) => {
            const base = answer()
            base.ingredientes.push({ id: "i5", nome, quantidade: 200, medida: "ml", origem: "despensa", ref: "D9", consumoEmbalagens: 0.2 })
            base.passos[1] = { ...base.passos[1]!, texto: "Junte {i1}, {i4} e {i5}.", usa: ["i1", "i4", "i5"] }
            return problems(base, ctx({ despensa: partial }))
        }
        expect(linkPartial("Leite desnatado").some((text) => text.includes("que é outro produto"))).toBe(true)
        expect(linkPartial("Leite semidesnatado")).toEqual([])
        expect(link("Leite desnatado", "D8")).toEqual([])
        expect(withIngredient({ id: "i5", nome: "Leite integral morno", quantidade: 200, medida: "ml", origem: "despensa", ref: "D6", consumoEmbalagens: 0.2 })).toEqual([])
    })

    it("abreviação pontuada (\"g.\") também converte: 600 g. de um pacote de 500 g passa do saldo; 250 g. grava 0,5", () => {
        const despensa = [...pantry, { ref: "D5", itemId: "item-trigo", nome: "Farinha de trigo", quantidade: 1, embalagem: "pacote" as const, conteudoValor: 500, conteudoUnidade: "g" as const, validade: null }]
        const withAmount = (quantidade: number) => {
            const base = answer()
            base.ingredientes.push({ id: "i5", nome: "Farinha de trigo", quantidade, medida: "g.", origem: "despensa", ref: "D5", consumoEmbalagens: 0.1 })
            base.passos[1] = { ...base.passos[1]!, texto: "Junte {i1}, {i4} e {i5}.", usa: ["i1", "i4", "i5"] }
            return validateChefAnswer(base, ctx({ despensa }))
        }
        const over = withAmount(600)
        expect(!over.ok && over.problemas.some((text) => text.includes("D5 (Farinha de trigo) soma 1.2"))).toBe(true)
        const fits = withAmount(250)
        expect(fits.ok && fits.receita.ingredientes.find((row) => row.id === "i5")!.consumoEmbalagens).toBe(0.5)
    })

    it("a fração vem da quantidade exibida quando a conversão é direta: 1.200 g passa do saldo mesmo com fração informada baixa", () => {
        const base = answer()
        base.ingredientes[1] = { ...base.ingredientes[1]!, quantidade: 1200, medida: "g", consumoEmbalagens: 0.1 }
        expect(problems(base).some((text) => text.includes("D2 (Peito de frango) soma 1.2"))).toBe(true)

        const derivada = answer()
        derivada.ingredientes[1] = { ...derivada.ingredientes[1]!, quantidade: 0.5, medida: "kg", consumoEmbalagens: 0.9 }
        const result = validateChefAnswer(derivada, ctx())
        expect(result.ok && result.receita.ingredientes.find((row) => row.id === "i2")!.consumoEmbalagens).toBe(0.5)
    })

    it("recusa consumo acima do disponível, somando as linhas do mesmo item", () => {
        const base = answer()
        base.ingredientes[1] = { ...base.ingredientes[1]!, quantidade: 700 }
        base.ingredientes.push({ id: "i5", nome: "Peito de frango desfiado", quantidade: 400, medida: "g", origem: "despensa", ref: "D2", consumoEmbalagens: 0.4 })
        base.passos[0] = { ...base.passos[0]!, texto: "Tempere {i2} e {i5} com {i3}.", usa: ["i2", "i3", "i5"] }
        expect(problems(base).some((text) => text.includes("só há 1"))).toBe(true)
    })

    it("posição 1: nada para comprar; nas outras, compra é aceita", () => {
        const base = answer()
        base.ingredientes.push({ id: "i5", nome: "Cebola", quantidade: 1, medida: "unidade", origem: "comprar" })
        base.passos[0] = { numero: 1, texto: "Refogue {i5} e tempere {i2} com {i3}.", usa: ["i2", "i3", "i5"] }
        expect(problems(base, ctx({ slider: 1 })).some((text) => text.includes('"Cebola" está como "comprar"'))).toBe(true)
        expect(validateChefAnswer(base, ctx({ slider: 3 })).ok).toBe(true)
    })

    it("na criação exige as porções pedidas; no ajuste, o resumo do que mudou", () => {
        expect(problems(answer({ porcoes: 4 })).some((text) => text.includes("render 2 porções"))).toBe(true)
        expect(problems(answer({ porcoes: 4 }), ctx({ tipo: "ajustar" })).some((text) => text.includes("oQueMudou"))).toBe(true)
        const ajuste = validateChefAnswer(answer({ porcoes: 4, oQueMudou: "Dobrei as quantidades." }), ctx({ tipo: "ajustar" }))
        expect(ajuste.ok && ajuste.oQueMudou).toBe("Dobrei as quantidades.")
    })
})

describe("básicos, vocabulário e vencimento", () => {
    it("reconhece os cinco básicos e recusa parecidos", () => {
        expect(basicOf("Pimenta-do-reino moída")).toBe("pimenta-do-reino")
        expect(basicOf("ÓLEO de soja")).toBe("óleo")
        expect(basicOf("Açúcar mascavo")).toBeNull()
        expect(basicOf("Azeite")).toBeNull()
    })

    it("acha os termos citados, com plural e sem acento, e o mais longo vence", () => {
        expect(mentionedTerms("Junte os tomates, as cebolas e o creme de leite")).toEqual(expect.arrayContaining(["tomate", "cebola", "creme de leite"]))
        expect(mentionedTerms("Junte o creme de leite")).not.toContain("leite")
        expect(mentionedTerms("Corte em rodelas a salsicha")).not.toContain("sal")
        expect(isTermCovered("leite", ["Leite integral"])).toBe(true)
        expect(isTermCovered("creme de leite", ["Leite integral"])).toBe(false)
        expect(isTermCovered("ovo", ["Ovos caipiras"])).toBe(true)
    })

    it("calcula dias até a validade no dia de São Paulo", () => {
        expect(todayIso(new Date("2026-12-14T02:00:00Z"))).toBe("2026-12-13")
        expect(daysUntil("2026-12-20", TODAY)).toBe(7)
        expect(isExpired("2026-12-12", TODAY)).toBe(true)
        expect(expiryLabel("2026-12-16", TODAY)).toBe("vence em 3 dias")
        expect(expiryLabel("2026-12-21", TODAY)).toBeNull()
    })

    it("formata quantidade e tempo", () => {
        expect(formatIngredientAmount({ quantidade: 2, medida: "colheres de sopa" })).toBe("2 colheres de sopa")
        expect(formatIngredientAmount({ quantidade: null, medida: "a gosto" })).toBe("a gosto")
        expect(formatPrepTime(70)).toBe("1 h 10 min")
    })
})

describe("desconto do Cozinhei", () => {
    it("agrupa o consumo por item e nunca deixa saldo negativo", () => {
        const rows = suggestedDiscounts({
            ingredientes: [
                { id: "i1", nome: "Frango", quantidade: 1, medida: "", origem: "despensa", itemId: "a", nomeItem: "Peito de frango", consumoEmbalagens: 0.3, embalagem: "bandeja", validade: null },
                { id: "i2", nome: "Frango desfiado", quantidade: 1, medida: "", origem: "despensa", itemId: "a", nomeItem: "Peito de frango", consumoEmbalagens: 0.1, embalagem: "bandeja", validade: null },
                { id: "i3", nome: "Sal", quantidade: null, medida: "", origem: "basico", itemId: null, nomeItem: null, consumoEmbalagens: null, embalagem: null, validade: null },
            ],
        })
        expect(rows).toEqual([{ itemId: "a", nomeItem: "Peito de frango", ingredientes: ["Frango", "Frango desfiado"], sugerido: 0.4 }])
        expect(planCookDiscount(1, 0.3)).toEqual({ depois: 0.7, descontado: 0.3 })
        expect(planCookDiscount(0.5, 2)).toEqual({ depois: 0, descontado: 0.5 })
    })
})
