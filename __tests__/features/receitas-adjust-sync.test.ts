import { describe, expect, it } from "vitest"
import { resolveAdjust } from "@/features/receitas/adjust-sync"
import type { RecipeGenerationDto } from "@/features/receitas/types"

/** Qual ajuste o detalhe mostra quando ele e a lista de pedidos discordam: pelos horários do servidor, nunca pela chegada. */

const gen = (status: RecipeGenerationDto["status"], atualizadoEm: string, id = "g1"): RecipeGenerationDto => ({ id, tipo: "ajustar", status, receitaId: "r1", erro: null, pedido: { texto: "", restricoes: [], porcoes: 2, slider: 1, priorizarVencimento: false }, ajuste: "x", createdAt: "2026-12-13T12:00:00.000Z", atualizadoEm })
const T0 = "2026-12-13T12:00:00.000Z"
const T1 = "2026-12-13T12:01:00.000Z"
const T2 = "2026-12-13T12:02:00.000Z"

describe("ajuste exibido no detalhe", () => {
    it("mesmo pedido: vale o atualizadoEm maior, venha de onde vier", () => {
        expect(resolveAdjust({ detail: gen("processando", T0), detailReadAt: T1, listed: gen("erro", T2), listAfterDetail: false })).toMatchObject({ ajuste: { status: "erro" }, refetch: "detail" })
        expect(resolveAdjust({ detail: gen("erro", T2), detailReadAt: T2, listed: gen("processando", T0), listAfterDetail: false })).toMatchObject({ ajuste: { status: "erro" }, refetch: "list" })
    })

    it("pedido s\u00f3 no detalhe: a lista vale s\u00f3 se lida depois dele", () => {
        expect(resolveAdjust({ detail: gen("erro", T0), detailReadAt: T1, listed: null, listAfterDetail: false })).toMatchObject({ ajuste: { status: "erro" }, refetch: "list" })
        expect(resolveAdjust({ detail: gen("erro", T0), detailReadAt: T1, listed: null, listAfterDetail: true })).toEqual({ ajuste: null, refetch: "detail" })
    })

    it("pedido s\u00f3 na lista: vale se gravado depois da leitura do detalhe", () => {
        expect(resolveAdjust({ detail: null, detailReadAt: T1, listed: gen("erro", T2), listAfterDetail: false })).toMatchObject({ ajuste: { status: "erro" }, refetch: "detail" })
        expect(resolveAdjust({ detail: null, detailReadAt: T2, listed: gen("erro", T1), listAfterDetail: false })).toEqual({ ajuste: null, refetch: "list" })
    })

    it("iguais: nada a reler", () => {
        expect(resolveAdjust({ detail: gen("erro", T1), detailReadAt: T1, listed: gen("erro", T1), listAfterDetail: false })).toMatchObject({ refetch: null })
        expect(resolveAdjust({ detail: null, detailReadAt: T1, listed: null, listAfterDetail: false })).toEqual({ ajuste: null, refetch: null })
    })
})
