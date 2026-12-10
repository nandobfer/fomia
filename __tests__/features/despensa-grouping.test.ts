import { describe, expect, it } from "vitest"
import { EMPTY_NUTRITION } from "@/features/despensa/schemas"
import { groupPantryItems, NO_CATEGORY_LABEL } from "@/features/despensa/grouping"
import type { PantryItemDto } from "@/features/despensa/types"

/** Agrupamento da lista da Minha despensa (primeira categoria, grafias, "Sem categoria", "Em falta"). */

let seq = 0
const item = (nome: string, categorias: string[], quantidade = 1): PantryItemDto => ({
    id: `i${++seq}`,
    nome,
    quantidade,
    embalagem: "unidade",
    conteudoValor: null,
    conteudoUnidade: null,
    categorias,
    marca: null,
    codigoBarras: null,
    nutricional: { ...EMPTY_NUTRITION },
    nutricionalExtra: [],
    fotos: [],
    updatedAt: "2026-12-10T00:00:00.000Z",
})

const view = (items: PantryItemDto[]) => groupPantryItems(items).map((group) => [group.label, group.items.map((row) => row.nome)])

describe("groupPantryItems", () => {
    it("cada item aparece uma vez, no grupo da primeira categoria", () => {
        expect(view([item("Arroz", ["Grãos", "Básicos"]), item("Sabão", ["Limpeza"]), item("Feijão", ["Básicos"])])).toEqual([
            ["Básicos", ["Feijão"]],
            ["Grãos", ["Arroz"]],
            ["Limpeza", ["Sabão"]],
        ])
    })

    it("grafias que só diferem em acento ou caixa formam um grupo, com a primeira grafia encontrada em ordem alfabética", () => {
        // Fora de ordem de propósito: o rótulo vem do item que vem primeiro em ordem alfabética (Arroz).
        const groups = groupPantryItems([item("Lentilha", ["GRÃOS"]), item("Feijão", ["graos"]), item("Arroz", ["Grãos"])])
        expect(groups).toHaveLength(1)
        expect(groups[0]!.label).toBe("Grãos")
        expect(groups[0]!.items.map((row) => row.nome)).toEqual(["Arroz", "Feijão", "Lentilha"])
    })

    it('"Sem categoria" fica no fim, depois de grupos que viriam depois em ordem alfabética', () => {
        expect(view([item("Vela", []), item("Água", ["Zebra"]), item("Pão", ["  "])]).map(([label]) => label)).toEqual(["Zebra", NO_CATEGORY_LABEL])
        expect(groupPantryItems([item("Vela", []), item("Pão", ["  "])])[0]!.items.map((row) => row.nome)).toEqual(["Pão", "Vela"])
    })

    it("grupos e itens em ordem alfabética (sem acento), com os Em falta no fim do grupo", () => {
        expect(view([item("Óleo", ["Mercearia"], 0), item("macarrão", ["Mercearia"]), item("Açúcar", ["Mercearia"], 0), item("Café", ["Mercearia"]), item("Detergente", ["Limpeza"])])).toEqual([
            ["Limpeza", ["Detergente"]],
            ["Mercearia", ["Café", "macarrão", "Açúcar", "Óleo"]],
        ])
    })

    it("lista vazia não tem grupos", () => {
        expect(groupPantryItems([])).toEqual([])
    })
})
