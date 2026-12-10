import { describe, expect, it } from "vitest"
import { adjustQuantitySchema, EMPTY_NUTRITION, reviewItemSchema } from "@/features/despensa/schemas"
import { escapeRegex, normalizeBarcode, normalizeName, uniqueCategories } from "@/features/despensa/normalize"
import { addQuantity, convertContent, formatPackaging, formatPackagingUnit, isStorableQuantity, roundQuantity, sameContent, stepQuantity, type Packaging } from "@/features/despensa/units"
import { legacyToPackaging } from "@/features/despensa/legacy"
import { pantryListFilter } from "@/features/despensa/server/items"

/** Embalagens e conteúdo, normalização, schemas e o filtro da lista. */

const review = (overrides: Record<string, unknown> = {}) => ({
    chave: "k1",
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
    foraDaNota: false,
    ...overrides,
})

const pack = (overrides: Partial<Packaging & { quantidade: number }> = {}) => ({ quantidade: 1, embalagem: "pacote" as const, conteudoValor: null, conteudoUnidade: null, ...overrides })

describe("passo do − / + no painel do item", () => {
    it("1 embalagem por toque", () => {
        expect(stepQuantity(2, 1)).toBe(3)
        expect(stepQuantity(2, -1)).toBe(1)
        expect(stepQuantity(1.5, 1)).toBe(2.5)
    })

    it("o − para em 0", () => {
        expect(stepQuantity(0.3, -1)).toBe(0)
        expect(stepQuantity(0, -1)).toBe(0)
    })

    it("tira o ruído de ponto flutuante e mantém o valor quando a soma não é finita", () => {
        expect(stepQuantity(0.1, 1)).toBe(1.1)
        expect(stepQuantity(Number.MAX_VALUE, 1)).toBe(Number.MAX_VALUE)
        expect(stepQuantity(Number.POSITIVE_INFINITY, -1)).toBe(Number.POSITIVE_INFINITY)
    })

    it("o arredondamento nunca inverte o sentido do toque (saldos com mais de 15 dígitos)", () => {
        expect(stepQuantity(1234567890123451, 1)).toBe(1234567890123452)
        expect(stepQuantity(1234567890123449, -1)).toBe(1234567890123448)
        for (const value of [1234567890123451, 1234567890123449, 2251799813685001, 123456789012345.6]) {
            expect(stepQuantity(value, 1)).toBeGreaterThan(value)
            expect(stepQuantity(value, -1)).toBeLessThan(value)
        }
    })
})

describe("conteúdo da embalagem", () => {
    it("converte mg↔g↔kg e ml↔L e recusa entre famílias", () => {
        expect(convertContent(2.5, "kg", "g")).toBe(2500)
        expect(convertContent(20, "mg", "g")).toBe(0.02)
        expect(convertContent(1, "kg", "mg")).toBe(1_000_000)
        expect(convertContent(750, "ml", "l")).toBe(0.75)
        expect(convertContent(12, "unidade", "unidade")).toBe(12)
        expect(convertContent(1, "kg", "unidade")).toBeNull()
        expect(convertContent(1, "kg", "l")).toBeNull()
    })

    it("conteúdos equivalentes são o mesmo; vazio só é igual a vazio", () => {
        expect(sameContent({ conteudoValor: 1000, conteudoUnidade: "g" }, { conteudoValor: 1, conteudoUnidade: "kg" })).toBe(true)
        expect(sameContent({ conteudoValor: 1, conteudoUnidade: "kg" }, { conteudoValor: 5, conteudoUnidade: "kg" })).toBe(false)
        expect(sameContent({ conteudoValor: 1, conteudoUnidade: "l" }, { conteudoValor: 1, conteudoUnidade: "kg" })).toBe(false)
        expect(sameContent({ conteudoValor: null, conteudoUnidade: null }, { conteudoValor: null, conteudoUnidade: null })).toBe(true)
        expect(sameContent({ conteudoValor: null, conteudoUnidade: null }, { conteudoValor: 1, conteudoUnidade: "kg" })).toBe(false)
    })

    it("mostra embalagens × conteúdo sem achatar", () => {
        expect(formatPackaging(pack({ quantidade: 2, embalagem: "caixa", conteudoValor: 1, conteudoUnidade: "kg" }))).toBe("2 caixas de 1 kg")
        expect(formatPackaging(pack({ quantidade: 1, embalagem: "caixa", conteudoValor: 20, conteudoUnidade: "mg" }))).toBe("1 caixa de 20 mg")
        expect(formatPackaging(pack({ quantidade: 1, embalagem: "caixa", conteudoValor: 12, conteudoUnidade: "unidade" }))).toBe("1 caixa com 12 unidades")
        expect(formatPackaging(pack({ quantidade: 3, embalagem: "unidade" }))).toBe("3 unidades")
        expect(formatPackaging(pack({ quantidade: 1.5, conteudoValor: 500, conteudoUnidade: "g" }))).toBe("1,5 pacote de 500 g")
        expect(formatPackaging(pack({ quantidade: 0, embalagem: "lata", conteudoValor: 2, conteudoUnidade: "l" }))).toBe("0 latas de 2 L")
        expect(formatPackaging(pack({ quantidade: 2, embalagem: "sache" }))).toBe("2 sachês")
        expect(formatPackaging(pack({ embalagem: "granel", conteudoValor: 1.234, conteudoUnidade: "kg" }))).toBe("1 porção a granel de 1,234 kg")
        expect(formatPackagingUnit(pack({ conteudoValor: 5, conteudoUnidade: "kg" }))).toBe("pacote de 5 kg")
    })

    it("incremento pequeno não some na conversão nem aparece como zero", () => {
        expect(convertContent(0.4, "g", "kg")).toBe(0.0004)
        expect(convertContent(0.0004, "g", "kg")).toBe(0.0000004)
        expect(convertContent(1e-9, "ml", "l")).toBeGreaterThan(0)
        expect(formatPackaging(pack({ quantidade: 0.0004 }))).toBe("< 0,001 pacote")
    })

    it("reposição positiva nunca reduz nem descarta o saldo grande", () => {
        const saldo = 1234567.890123
        expect(addQuantity(saldo, 0.000001)).toBeGreaterThan(saldo)
        expect(addQuantity(0.1, 0.2)).toBe(0.3)
        expect(addQuantity(5, 0.5)).toBe(5.5)
    })

    it("o arredondamento nunca transforma um saldo finito em infinito", () => {
        expect(roundQuantity(Number.MAX_VALUE)).toBe(Number.MAX_VALUE)
        expect(addQuantity(Number.MAX_VALUE, 1)).toBe(Number.MAX_VALUE)
        expect(isStorableQuantity(addQuantity(Number.MAX_VALUE, Number.MAX_VALUE))).toBe(false)
    })

    it("conversão de conteúdo grande que cabe não estoura no passo intermediário", () => {
        expect(convertContent(1e306, "kg", "kg")).toBe(1e306)
        expect(convertContent(1e306, "g", "kg")).toBe(1e303)
    })
})

describe("formato antigo (quantidade + unidade)", () => {
    it("peso ou volume vira 1 unidade com esse conteúdo", () => {
        expect(legacyToPackaging(96, "g")).toEqual({ quantidade: 1, embalagem: "unidade", conteudoValor: 96, conteudoUnidade: "g" })
        expect(legacyToPackaging(1.5, "l")).toEqual({ quantidade: 1, embalagem: "unidade", conteudoValor: 1.5, conteudoUnidade: "l" })
    })

    it("unidade mantém a contagem, sem conteúdo; zero fica em falta, sem conteúdo", () => {
        expect(legacyToPackaging(12, "unidade")).toEqual({ quantidade: 12, embalagem: "unidade", conteudoValor: null, conteudoUnidade: null })
        expect(legacyToPackaging(0, "kg")).toEqual({ quantidade: 0, embalagem: "unidade", conteudoValor: null, conteudoUnidade: null })
    })
})

describe("normalização", () => {
    it("nome sem acento, caixa nem espaços repetidos", () => {
        expect(normalizeName("  Feijão   PRETO ")).toBe("feijao preto")
    })

    it("código de barras só com dígitos e letras", () => {
        expect(normalizeBarcode("789 1234-5")).toBe("78912345")
        expect(normalizeBarcode("  ")).toBeNull()
    })

    it("categorias sem repetidas", () => {
        expect(uniqueCategories(["Grãos", "graos", " Laticínios "])).toEqual(["Grãos", "Laticínios"])
    })

    it("a busca com ( ou [ vira regex válida e literal", () => {
        const pattern = escapeRegex("arroz (5kg) [promo")
        expect(() => new RegExp(pattern)).not.toThrow()
        expect(new RegExp(pattern).test("arroz (5kg) [promo")).toBe(true)
        const filter = pantryListFilter("507f1f77bcf86cd799439011", { busca: "Feijão (", categorias: ["Grãos"] })
        expect(filter).toMatchObject({ nomeNormalizado: { $regex: "feijao \\(" }, categoriasNormalizadas: { $in: ["graos"] } })
        expect(String(filter.userId)).toBe("507f1f77bcf86cd799439011")
    })
})

describe("schemas", () => {
    it("a conferência exige embalagens maior que zero e o tipo da lista", () => {
        expect(reviewItemSchema.safeParse(review()).success).toBe(true)
        expect(reviewItemSchema.safeParse(review({ quantidade: 0 })).success).toBe(false)
        expect(reviewItemSchema.safeParse(review({ quantidade: -1 })).success).toBe(false)
        expect(reviewItemSchema.safeParse(review({ embalagem: "kg" })).success).toBe(false)
        expect(reviewItemSchema.safeParse(review({ unidade: "kg", embalagem: undefined })).success).toBe(false)
        expect(reviewItemSchema.safeParse(review({ nome: "  " })).success).toBe(false)
    })

    it("o conteúdo vem completo (valor e unidade) ou vazio, e maior que zero", () => {
        expect(reviewItemSchema.safeParse(review({ conteudoValor: 20, conteudoUnidade: "mg" })).success).toBe(true)
        expect(reviewItemSchema.safeParse(review({ conteudoValor: null, conteudoUnidade: null })).success).toBe(true)
        expect(reviewItemSchema.safeParse(review({ conteudoValor: null })).success).toBe(false)
        expect(reviewItemSchema.safeParse(review({ conteudoUnidade: null })).success).toBe(false)
        expect(reviewItemSchema.safeParse(review({ conteudoValor: 0 })).success).toBe(false)
        expect(reviewItemSchema.safeParse(review({ conteudoUnidade: "lb" })).success).toBe(false)
    })

    it("o ajuste aceita zero e decimais, nunca negativo", () => {
        expect(adjustQuantitySchema.safeParse({ quantidadeEmbalagens: 0 }).success).toBe(true)
        expect(adjustQuantitySchema.safeParse({ quantidadeEmbalagens: 0.5 }).success).toBe(true)
        expect(adjustQuantitySchema.safeParse({ quantidadeEmbalagens: -0.1 }).success).toBe(false)
    })
})
