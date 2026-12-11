import { describe, expect, it } from "vitest"
import type { MergeableItem } from "@/features/despensa/merge"
import { applyProductReading, combineProductReading, decideProductSave } from "@/features/despensa/product-reading"
import { EMPTY_NUTRITION, type ReviewItem } from "@/features/despensa/schemas"

/**
 * "Adicionar produto": código lido no aparelho + rótulo lido pela IA viram um produto; grava direto só no produto já
 * cadastrado pelo código; a leitura soma 1 embalagem e sobrescreve o que o rótulo trouxe.
 */

const ARROZ = "7891000100103"
const OUTRO = "7891000100110"
let key = 0
const newKey = () => `k${++key}`
const review = (overrides: Partial<ReviewItem> = {}): ReviewItem => ({ chave: "c", nome: "Arroz", quantidade: 1, embalagem: "pacote", conteudoValor: 5, conteudoUnidade: "kg", categorias: [], marca: null, codigoBarras: null, nutricional: { ...EMPTY_NUTRITION }, nutricionalExtra: [], fotos: [], foraDaNota: false, validade: null, ...overrides })
type Foto = { id: string; capa?: boolean }
const existing = (overrides: Partial<MergeableItem<Foto>> = {}): MergeableItem<Foto> => ({ nome: "Arroz", quantidade: 2, embalagem: "pacote", conteudoValor: 5, conteudoUnidade: "kg", categorias: ["Grãos"], marca: "Tio", codigoBarras: ARROZ, nutricional: { ...EMPTY_NUTRITION, sodioMg: 5 }, nutricionalExtra: [{ nome: "Ferro", valor: 1, unidade: "mg" }], fotos: [{ id: "capa", capa: true }], validade: "2026-01-31", nomesNota: [], ...overrides })

describe("combineProductReading", () => {
    it("código lido + rótulo: um produto com o código e todas as fotos (as apontadas pela IA primeiro)", () => {
        const reading = combineProductReading({ codigosDasFotos: [[], [ARROZ]], itens: [review({ nome: "Arroz Tio João", fotos: ["f2"] })], fotos: ["f1", "f2"], newKey })
        expect(reading).toMatchObject({ codigo: ARROZ, codigosDivergentes: false, rotulo: true, item: { nome: "Arroz Tio João", codigoBarras: ARROZ, fotos: ["f2", "f1"] } })
    })

    it("só o código: proposta mínima sem nome, 1 unidade, com as fotos", () => {
        const reading = combineProductReading({ codigosDasFotos: [[ARROZ]], itens: [], fotos: ["f1"], newKey })
        expect(reading).toMatchObject({ codigo: ARROZ, rotulo: false, item: { nome: "", quantidade: 1, embalagem: "unidade", codigoBarras: ARROZ, fotos: ["f1"] } })
    })

    it("só o rótulo: produto sem código; nada lido: vazio", () => {
        expect(combineProductReading({ codigosDasFotos: [[]], itens: [review()], fotos: ["f1"], newKey })).toMatchObject({ codigo: null, rotulo: true, item: { codigoBarras: null } })
        expect(combineProductReading({ codigosDasFotos: [[]], itens: [], fotos: ["f1"], newKey })).toEqual({ item: null, codigo: null, codigosDivergentes: false, rotulo: false })
    })

    it("código que a IA leu vale só com o dígito verificador certo; o do aparelho vence o da IA", () => {
        expect(combineProductReading({ codigosDasFotos: [[]], itens: [review({ codigoBarras: "7891000100104" })], fotos: [], newKey }).codigo).toBeNull()
        expect(combineProductReading({ codigosDasFotos: [[]], itens: [review({ codigoBarras: ARROZ })], fotos: [], newKey }).codigo).toBe(ARROZ)
        expect(combineProductReading({ codigosDasFotos: [[OUTRO]], itens: [review({ codigoBarras: ARROZ })], fotos: [], newKey }).codigo).toBe(OUTRO)
    })

    it("códigos diferentes nas fotos ficam marcados como divergentes", () => {
        expect(combineProductReading({ codigosDasFotos: [[ARROZ], [OUTRO]], itens: [review()], fotos: [], newKey }).codigosDivergentes).toBe(true)
    })

    it("mais de um item da IA vira um produto só, completando o que faltava no primeiro", () => {
        const reading = combineProductReading({ codigosDasFotos: [], itens: [review({ nome: "Granola", marca: null }), review({ nome: "", marca: "Mãe Terra", categorias: ["Cereais"], validade: "2027-01-01" })], fotos: [], newKey })
        expect(reading.item).toMatchObject({ nome: "Granola", marca: "Mãe Terra", categorias: ["Cereais"], validade: "2027-01-01" })
    })
})

describe("decideProductSave", () => {
    const despensa = [{ id: "i1", codigoBarras: ARROZ }]
    it("grava direto só quando o código lido (único) já é de um produto da despensa", () => {
        expect(decideProductSave(combineProductReading({ codigosDasFotos: [[ARROZ]], itens: [], fotos: [], newKey }), despensa)).toEqual({ tipo: "direto", itemId: "i1" })
        expect(decideProductSave(combineProductReading({ codigosDasFotos: [[OUTRO]], itens: [], fotos: [], newKey }), despensa)).toEqual({ tipo: "conferencia" })
        expect(decideProductSave(combineProductReading({ codigosDasFotos: [], itens: [review()], fotos: [], newKey }), despensa)).toEqual({ tipo: "conferencia" })
        expect(decideProductSave(combineProductReading({ codigosDasFotos: [[ARROZ], [OUTRO]], itens: [review()], fotos: [], newKey }), despensa)).toEqual({ tipo: "conferencia" })
    })
})

describe("applyProductReading", () => {
    const entrada = (overrides: Partial<MergeableItem<Foto>> = {}) => ({ ...existing({ quantidade: 1, fotos: [] }), ...overrides })

    it("soma 1 embalagem e o rótulo sobrescreve campo a campo; categorias somadas, embalagem e código mantidos", () => {
        const rotulo = review({ nome: "Arroz Tio João tipo 1", marca: "Tio João", conteudoValor: 1, conteudoUnidade: "kg", categorias: ["Básicos"], embalagem: "saco", codigoBarras: "999", nutricional: { ...EMPTY_NUTRITION, carboidratosG: 40 }, validade: "2027-03-31" })
        const { dados, alterados } = applyProductReading(existing(), { entrada: entrada({ embalagem: "saco" }), rotulo, fotos: [] })
        expect(dados).toMatchObject({ nome: "Arroz Tio João tipo 1", marca: "Tio João", quantidade: 3, embalagem: "pacote", codigoBarras: ARROZ, conteudoValor: 1, conteudoUnidade: "kg", categorias: ["Grãos", "Básicos"], validade: "2027-03-31" })
        // Campo nutricional não lido fica; linhas extras sem leitura ficam.
        expect(dados.nutricional).toMatchObject({ sodioMg: 5, carboidratosG: 40 })
        expect(dados.nutricionalExtra).toEqual([{ nome: "Ferro", valor: 1, unidade: "mg" }])
        expect(alterados).toEqual(["nome", "marca", "conteudo", "categorias", "nutricional", "validade"])
    })

    it("conteúdo só com valor e unidade juntos; sem rótulo, só soma", () => {
        expect(applyProductReading(existing(), { entrada: entrada(), rotulo: review({ conteudoValor: 2, conteudoUnidade: null }), fotos: [] }).dados).toMatchObject({ conteudoValor: 5, conteudoUnidade: "kg" })
        const { dados, alterados } = applyProductReading(existing(), { entrada: entrada(), rotulo: null, fotos: [], nomeNota: "ARROZ TJ 5KG" })
        expect(dados).toMatchObject({ nome: "Arroz", quantidade: 3, nomesNota: ["ARROZ TJ 5KG"] })
        expect(alterados).toEqual([])
    })

    it("a granel soma o conteúdo pela regra de sempre", () => {
        const granel = existing({ embalagem: "granel", quantidade: 1, conteudoValor: 1.2, conteudoUnidade: "kg" })
        expect(applyProductReading(granel, { entrada: entrada({ embalagem: "granel", quantidade: 1, conteudoValor: 0.5, conteudoUnidade: "kg" }), rotulo: null, fotos: [] }).dados).toMatchObject({ quantidade: 1, conteudoValor: 1.7 })
    })

    it("fotos acrescentadas com a capa preservada, até o teto", () => {
        const fotos = Array.from({ length: 11 }, (_, index) => ({ id: `f${index}`, capa: index === 0 }))
        const { dados, descartadas } = applyProductReading(existing({ fotos }), { entrada: entrada(), rotulo: null, fotos: [{ id: "n1" }, { id: "n2" }] })
        expect(dados.fotos.map((foto) => foto.id)).toEqual([...fotos.map((foto) => foto.id), "n1"])
        expect(dados.fotos.filter((foto) => foto.capa).map((foto) => foto.id)).toEqual(["f0"])
        expect(descartadas).toBe(1)
    })
})
