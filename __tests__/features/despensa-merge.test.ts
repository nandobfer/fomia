import { describe, expect, it } from "vitest"
import { planMerge, type MergeableItem } from "@/features/despensa/merge"
import { EMPTY_NUTRITION } from "@/features/despensa/schemas"

/** Regras de soma: mesma função na conferência (aviso) e no servidor (gravação). `quantidade` = embalagens. */

const item = (overrides: Partial<MergeableItem<string>> = {}): MergeableItem<string> => ({
    nome: "Arroz",
    quantidade: 1,
    embalagem: "pacote",
    conteudoValor: 1,
    conteudoUnidade: "kg",
    categorias: [],
    marca: null,
    codigoBarras: null,
    nutricional: { ...EMPTY_NUTRITION },
    nutricionalExtra: [],
    fotos: [],
    ...overrides,
})
const existing = (id: string, overrides: Partial<MergeableItem<string>> = {}) => ({ id, ...item(overrides) })

describe("regras de soma da despensa", () => {
    it("mesmo nome (sem caixa nem acento) e mesma embalagem soma as embalagens, de qualquer marca", () => {
        const plan = planMerge([existing("a", { nome: "Feijão Preto", quantidade: 1, marca: "X" })], [item({ nome: "feijao preto", quantidade: 2, marca: "Y" })])
        expect(plan.destinos[0]).toMatchObject({ tipo: "existente", id: "a", nome: "Feijão Preto", quantidade: 1, embalagem: "pacote", conteudoValor: 1, conteudoUnidade: "kg", divergente: false })
        expect(plan.atualizacoes[0]!.dados).toMatchObject({ quantidade: 3, marca: "X", conteudoValor: 1, conteudoUnidade: "kg" })
        expect(plan.criacoes).toHaveLength(0)
    })

    it("mesmo código de barras soma as embalagens e mantém a embalagem do existente, marcando a divergência", () => {
        const plan = planMerge([existing("a", { nome: "Arroz Tio João", codigoBarras: "789", quantidade: 2, conteudoValor: 5 })], [item({ nome: "Arroz agulhinha", codigoBarras: "789", quantidade: 3, embalagem: "saco", conteudoValor: 1 })])
        expect(plan.destinos[0]).toMatchObject({ tipo: "existente", id: "a", divergente: true })
        expect(plan.atualizacoes[0]!.dados).toMatchObject({ nome: "Arroz Tio João", quantidade: 5, embalagem: "pacote", conteudoValor: 5, conteudoUnidade: "kg" })
        expect(plan.criacoes).toHaveLength(0)
    })

    it("mesmo código com a mesma embalagem não marca divergência", () => {
        const plan = planMerge([existing("a", { codigoBarras: "789", conteudoValor: 1000, conteudoUnidade: "g" })], [item({ codigoBarras: "789" })])
        expect(plan.destinos[0]).toMatchObject({ divergente: false })
    })

    it("mesmo código com conteúdo vazio no existente: preenche o conteúdo", () => {
        const plan = planMerge([existing("a", { codigoBarras: "789", conteudoValor: null, conteudoUnidade: null })], [item({ codigoBarras: "789", conteudoValor: 20, conteudoUnidade: "mg" })])
        expect(plan.atualizacoes[0]!.dados).toMatchObject({ quantidade: 2, conteudoValor: 20, conteudoUnidade: "mg" })
    })

    it("mesmo nome com códigos de barras diferentes cria outro item", () => {
        const plan = planMerge([existing("a", { codigoBarras: "111" })], [item({ codigoBarras: "222" })])
        expect(plan.destinos[0]).toBeNull()
        expect(plan.criacoes).toHaveLength(1)
        expect(plan.atualizacoes).toHaveLength(0)
    })

    it("só um com código de barras e a mesma embalagem: soma e o existente herda o código", () => {
        const plan = planMerge([existing("a")], [item({ codigoBarras: "789" })])
        expect(plan.atualizacoes[0]!.dados.codigoBarras).toBe("789")
    })

    it("sem código, conteúdos equivalentes somam: 1 pacote de 1 kg + 2 pacotes de 1000 g = 3 pacotes de 1 kg", () => {
        const plan = planMerge([existing("a")], [item({ quantidade: 2, conteudoValor: 1000, conteudoUnidade: "g" })])
        expect(plan.atualizacoes[0]!.dados).toMatchObject({ quantidade: 3, conteudoValor: 1, conteudoUnidade: "kg" })
    })

    it("sem código, ml e L equivalentes somam", () => {
        const plan = planMerge([existing("a", { nome: "Leite", embalagem: "caixa", conteudoValor: 1, conteudoUnidade: "l" })], [item({ nome: "Leite", embalagem: "caixa", quantidade: 6, conteudoValor: 1000, conteudoUnidade: "ml" })])
        expect(plan.atualizacoes[0]!.dados).toMatchObject({ quantidade: 7, conteudoValor: 1, conteudoUnidade: "l" })
    })

    it("sem código, conteúdos diferentes (1 kg × 5 kg) viram itens separados", () => {
        const plan = planMerge([existing("a")], [item({ conteudoValor: 5 })])
        expect(plan.destinos[0]).toBeNull()
        expect(plan.criacoes[0]!.dados).toMatchObject({ quantidade: 1, conteudoValor: 5, conteudoUnidade: "kg" })
    })

    it("sem código, tipos de embalagem diferentes viram itens separados", () => {
        const plan = planMerge([existing("a")], [item({ embalagem: "saco" })])
        expect(plan.destinos[0]).toBeNull()
    })

    it("sem código, conteúdo vazio e conteúdo preenchido viram itens separados", () => {
        const plan = planMerge([existing("a", { conteudoValor: null, conteudoUnidade: null })], [item()])
        expect(plan.destinos[0]).toBeNull()
    })

    it("sem código, famílias diferentes (kg × unidade) viram itens separados", () => {
        const plan = planMerge([existing("a", { nome: "Ovos", embalagem: "bandeja" })], [item({ nome: "Ovos", embalagem: "bandeja", conteudoValor: 12, conteudoUnidade: "unidade" })])
        expect(plan.destinos[0]).toBeNull()
    })

    it("granel soma o conteúdo numa porção: 1,2 kg + 800 g = 2 kg", () => {
        const plan = planMerge([existing("a", { nome: "Banana", embalagem: "granel", conteudoValor: 1.2 })], [item({ nome: "Banana", embalagem: "granel", conteudoValor: 800, conteudoUnidade: "g" })])
        expect(plan.atualizacoes[0]!.dados).toMatchObject({ quantidade: 1, embalagem: "granel", conteudoValor: 2, conteudoUnidade: "kg" })
    })

    it("granel em falta recebe só o conteúdo novo", () => {
        const plan = planMerge([existing("a", { nome: "Banana", embalagem: "granel", quantidade: 0, conteudoValor: 1.2 })], [item({ nome: "Banana", embalagem: "granel", conteudoValor: 0.5 })])
        expect(plan.atualizacoes[0]!.dados).toMatchObject({ quantidade: 1, conteudoValor: 0.5 })
    })

    it("saldo grande recebe a reposição sem perder casas", () => {
        const plan = planMerge([existing("a", { quantidade: 1234567.890123 })], [item({ quantidade: 0.001 })])
        expect(plan.atualizacoes[0]!.dados.quantidade).toBeGreaterThan(1234567.890123)
    })

    it("item em falta (zero) soma normalmente", () => {
        const plan = planMerge([existing("a", { quantidade: 0 })], [item({ quantidade: 2 })])
        expect(plan.atualizacoes[0]!.dados.quantidade).toBe(2)
    })

    it("o mesmo produto duas vezes no envio soma entre si", () => {
        const plan = planMerge([], [item({ quantidade: 1 }), item({ nome: "ARROZ", quantidade: 2, conteudoValor: 1000, conteudoUnidade: "g" })])
        expect(plan.destinos).toEqual([null, { tipo: "conferencia", indice: 0, nome: "Arroz", quantidade: 1, embalagem: "pacote", conteudoValor: 1, conteudoUnidade: "kg", divergente: false }])
        expect(plan.criacoes).toEqual([expect.objectContaining({ origens: [0, 1], dados: expect.objectContaining({ quantidade: 3 }) })])
    })

    it("a identidade não depende da quantidade: duas leituras com quantidades diferentes caem no mesmo destino", () => {
        const plan = planMerge([existing("a", { quantidade: 7 })], [item({ quantidade: 1 }), item({ quantidade: 4 })])
        expect(plan.destinos.map((row) => row && row.tipo === "existente" && row.id)).toEqual(["a", "a"])
        expect(plan.atualizacoes).toHaveLength(1)
        expect(plan.atualizacoes[0]!.dados.quantidade).toBe(12)
    })

    it("mantém os dados do existente, preenche só os vazios e acrescenta categorias e fotos", () => {
        const plan = planMerge(
            [existing("a", { marca: "X", categorias: ["Grãos"], fotos: ["f1"], nutricional: { ...EMPTY_NUTRITION, proteinasG: 7 }, nutricionalExtra: [{ nome: "Ferro", valor: 1, unidade: "mg" }] })],
            [item({ marca: "Y", categorias: ["grãos", "Básicos"], fotos: ["f2"], nutricional: { ...EMPTY_NUTRITION, proteinasG: 9, sodioMg: 3 }, nutricionalExtra: [{ nome: "ferro", valor: 2, unidade: "mg" }, { nome: "Zinco", valor: 1, unidade: "mg" }] })],
        )
        const dados = plan.atualizacoes[0]!.dados
        expect(dados.marca).toBe("X")
        expect(dados.categorias).toEqual(["Grãos", "Básicos"])
        expect(dados.fotos).toEqual(["f1", "f2"])
        expect(dados.nutricional).toMatchObject({ proteinasG: 7, sodioMg: 3 })
        expect(dados.nutricionalExtra.map((row) => row.nome)).toEqual(["Ferro", "Zinco"])
    })

    it("existente sem mudança não é atualizado", () => {
        const plan = planMerge([existing("a"), existing("b", { nome: "Feijão" })], [item({ nome: "Feijão" })])
        expect(plan.atualizacoes.map((row) => row.id)).toEqual(["b"])
    })
})
