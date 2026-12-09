import { describe, expect, it } from "vitest"
import { planMerge, type MergeableItem } from "@/features/despensa/merge"
import { EMPTY_NUTRITION } from "@/features/despensa/schemas"

/** Regras de soma da seção 7: mesma função na conferência (aviso) e no servidor (gravação). */

const item = (overrides: Partial<MergeableItem<string>> = {}): MergeableItem<string> => ({
    nome: "Arroz",
    quantidade: 1,
    unidade: "kg",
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
    it("mesmo nome sem diferenciar caixa e acento soma, de qualquer marca", () => {
        const plan = planMerge([existing("a", { nome: "Feijão Preto", quantidade: 1, marca: "X" })], [item({ nome: "feijao preto", quantidade: 2, marca: "Y" })])
        expect(plan.destinos[0]).toMatchObject({ tipo: "existente", id: "a", nome: "Feijão Preto", quantidade: 1, unidade: "kg" })
        expect(plan.atualizacoes[0]!.dados).toMatchObject({ quantidade: 3, marca: "X" })
        expect(plan.criacoes).toHaveLength(0)
    })

    it("mesmo código de barras com nomes diferentes soma", () => {
        const plan = planMerge([existing("a", { nome: "Arroz Tio João", codigoBarras: "789" })], [item({ nome: "Arroz agulhinha", codigoBarras: "789" })])
        expect(plan.destinos[0]).toMatchObject({ tipo: "existente", id: "a" })
    })

    it("mesmo nome com códigos de barras diferentes cria outro item", () => {
        const plan = planMerge([existing("a", { codigoBarras: "111" })], [item({ codigoBarras: "222" })])
        expect(plan.destinos[0]).toBeNull()
        expect(plan.criacoes).toHaveLength(1)
        expect(plan.atualizacoes).toHaveLength(0)
    })

    it("só um com código de barras: soma e o existente herda o código", () => {
        const plan = planMerge([existing("a")], [item({ codigoBarras: "789" })])
        expect(plan.atualizacoes[0]!.dados.codigoBarras).toBe("789")
    })

    it("converte g para kg na unidade do existente: 5 kg + 500 g = 5,5 kg", () => {
        const plan = planMerge([existing("a", { quantidade: 5 })], [item({ quantidade: 500, unidade: "g" })])
        expect(plan.atualizacoes[0]!.dados).toMatchObject({ quantidade: 5.5, unidade: "kg" })
    })

    it("converte ml e L", () => {
        const plan = planMerge([existing("a", { nome: "Leite", quantidade: 1500, unidade: "ml" })], [item({ nome: "Leite", quantidade: 1, unidade: "l" })])
        expect(plan.atualizacoes[0]!.dados).toMatchObject({ quantidade: 2500, unidade: "ml" })
    })

    it("unidades que não se convertem (kg × unidade) criam outro item com o mesmo nome", () => {
        const plan = planMerge([existing("a", { nome: "Ovos", unidade: "kg" })], [item({ nome: "Ovos", quantidade: 12, unidade: "unidade" })])
        expect(plan.destinos[0]).toBeNull()
        expect(plan.criacoes[0]!.dados).toMatchObject({ nome: "Ovos", quantidade: 12, unidade: "unidade" })
    })

    it("saldo grande recebe a reposição sem perder casas", () => {
        const plan = planMerge([existing("a", { quantidade: 1234567.890123 })], [item({ quantidade: 0.001, unidade: "g" })])
        expect(plan.atualizacoes[0]!.dados.quantidade).toBeGreaterThan(1234567.890123)
    })

    it("item em falta (zero) soma normalmente", () => {
        const plan = planMerge([existing("a", { quantidade: 0 })], [item({ quantidade: 2 })])
        expect(plan.atualizacoes[0]!.dados.quantidade).toBe(2)
    })

    it("o mesmo produto duas vezes no envio soma entre si", () => {
        const plan = planMerge([], [item({ quantidade: 1 }), item({ nome: "ARROZ", quantidade: 500, unidade: "g" })])
        expect(plan.destinos).toEqual([null, { tipo: "conferencia", indice: 0, nome: "Arroz", quantidade: 1, unidade: "kg" }])
        expect(plan.criacoes).toEqual([expect.objectContaining({ origens: [0, 1], dados: expect.objectContaining({ quantidade: 1.5 }) })])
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
