import { describe, expect, it } from "vitest"
import { adjustQuantitySchema, EMPTY_NUTRITION, reviewItemSchema } from "@/features/despensa/schemas"
import { escapeRegex, normalizeBarcode, normalizeName, uniqueCategories } from "@/features/despensa/normalize"
import { addQuantity, convertQuantity, formatAmount, isStorableQuantity, QUANTITY_STEPS, roundQuantity, stepQuantity } from "@/features/despensa/units"
import { pantryListFilter } from "@/features/despensa/server/items"

/** Unidades, normalização, schemas e o filtro da lista. */

const review = (overrides: Record<string, unknown> = {}) => ({
    chave: "k1",
    nome: "Arroz",
    quantidade: 1,
    unidade: "kg",
    categorias: [],
    marca: null,
    codigoBarras: null,
    nutricional: { ...EMPTY_NUTRITION },
    nutricionalExtra: [],
    fotos: [],
    foraDaNota: false,
    ...overrides,
})

describe("passo do − / + no painel do item", () => {
    it("1 para unidade, 100 para g e ml, 0,5 para kg e L", () => {
        expect(QUANTITY_STEPS).toEqual({ unidade: 1, g: 100, ml: 100, kg: 0.5, l: 0.5 })
        expect(stepQuantity(2, "unidade", 1)).toBe(3)
        expect(stepQuantity(250, "g", 1)).toBe(350)
        expect(stepQuantity(250, "ml", -1)).toBe(150)
        expect(stepQuantity(1, "kg", 1)).toBe(1.5)
        expect(stepQuantity(2, "l", -1)).toBe(1.5)
    })

    it("o − para em 0", () => {
        expect(stepQuantity(0.3, "kg", -1)).toBe(0)
        expect(stepQuantity(50, "g", -1)).toBe(0)
        expect(stepQuantity(0, "unidade", -1)).toBe(0)
    })

    it("tira o ruído de ponto flutuante e mantém o valor quando a soma não é finita", () => {
        expect(stepQuantity(0.1, "kg", 1)).toBe(0.6)
        expect(stepQuantity(0.7, "l", -1)).toBe(0.2)
        expect(stepQuantity(Number.MAX_VALUE, "g", 1)).toBe(Number.MAX_VALUE)
        expect(stepQuantity(Number.POSITIVE_INFINITY, "g", -1)).toBe(Number.POSITIVE_INFINITY)
    })

    it("o arredondamento nunca inverte o sentido do toque (saldos com mais de 15 dígitos)", () => {
        // + : 1234567890123451 + 1 arredondaria para …450 (menor que o saldo).
        expect(stepQuantity(1234567890123451, "unidade", 1)).toBe(1234567890123452)
        // − : 1234567890123449 − 1 arredondaria para …450 (maior que o saldo).
        expect(stepQuantity(1234567890123449, "unidade", -1)).toBe(1234567890123448)
        for (const value of [1234567890123451, 1234567890123449, 2251799813685001, 123456789012345.6]) {
            expect(stepQuantity(value, "unidade", 1)).toBeGreaterThan(value)
            expect(stepQuantity(value, "unidade", -1)).toBeLessThan(value)
            expect(stepQuantity(value, "kg", 1)).toBeGreaterThan(value)
            expect(stepQuantity(value, "kg", -1)).toBeLessThan(value)
        }
    })
})

describe("unidades", () => {
    it("converte dentro da família e recusa entre famílias", () => {
        expect(convertQuantity(2.5, "kg", "g")).toBe(2500)
        expect(convertQuantity(750, "ml", "l")).toBe(0.75)
        expect(convertQuantity(1, "kg", "unidade")).toBeNull()
        expect(convertQuantity(1, "kg", "l")).toBeNull()
    })

    it("mostra a quantidade em pt-BR com L maiúsculo", () => {
        expect(formatAmount(5.5, "kg")).toBe("5,5 kg")
        expect(formatAmount(2, "l")).toBe("2 L")
    })

    it("incremento pequeno não some na conversão nem aparece como zero", () => {
        expect(convertQuantity(0.4, "g", "kg")).toBe(0.0004)
        // Abaixo de qualquer precisão fixa de casas decimais: continua positivo.
        expect(convertQuantity(0.0004, "g", "kg")).toBe(0.0000004)
        expect(convertQuantity(1e-9, "ml", "l")).toBeGreaterThan(0)
        expect(convertQuantity(2.5, "kg", "g")).toBe(2500)
    })

    it("reposição positiva nunca reduz nem descarta o saldo grande", () => {
        const saldo = 1234567.890123
        const total = addQuantity(saldo, convertQuantity(1, "g", "kg")!)
        expect(total).toBeGreaterThan(saldo)
        expect(total).toBeCloseTo(1234567.891123, 6)
        expect(addQuantity(saldo, 0.000001)).toBeGreaterThan(saldo)
        expect(addQuantity(0.1, 0.2)).toBe(0.3)
        expect(addQuantity(5, 0.5)).toBe(5.5)
    })

    it("o arredondamento nunca transforma um saldo finito em infinito", () => {
        expect(roundQuantity(Number.MAX_VALUE)).toBe(Number.MAX_VALUE)
        expect(addQuantity(Number.MAX_VALUE, 1)).toBe(Number.MAX_VALUE)
        expect(Number.isFinite(addQuantity(Number.MAX_VALUE, 1))).toBe(true)
        expect(isStorableQuantity(addQuantity(Number.MAX_VALUE, Number.MAX_VALUE))).toBe(false)
    })

    it("conversão de quantidade grande que cabe não estoura no passo intermediário", () => {
        expect(convertQuantity(1e306, "kg", "kg")).toBe(1e306)
        expect(convertQuantity(1e306, "g", "kg")).toBe(1e303)
        expect(isStorableQuantity(addQuantity(1, convertQuantity(1e306, "kg", "kg")!))).toBe(true)
        expect(formatAmount(0.0004, "kg")).toBe("< 0,001 kg")
        expect(formatAmount(0, "kg")).toBe("0 kg")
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
    it("a conferência exige quantidade maior que zero e unidade da lista", () => {
        expect(reviewItemSchema.safeParse(review()).success).toBe(true)
        expect(reviewItemSchema.safeParse(review({ quantidade: 0 })).success).toBe(false)
        expect(reviewItemSchema.safeParse(review({ quantidade: -1 })).success).toBe(false)
        expect(reviewItemSchema.safeParse(review({ unidade: "pacote" })).success).toBe(false)
        expect(reviewItemSchema.safeParse(review({ nome: "  " })).success).toBe(false)
    })

    it("o ajuste aceita zero e decimais, nunca negativo", () => {
        expect(adjustQuantitySchema.safeParse({ quantidade: 0 }).success).toBe(true)
        expect(adjustQuantitySchema.safeParse({ quantidade: 0.5 }).success).toBe(true)
        expect(adjustQuantitySchema.safeParse({ quantidade: -0.1 }).success).toBe(false)
    })
})
