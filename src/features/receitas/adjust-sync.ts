import type { RecipeGenerationDto } from "./types"

/**
 * Qual ajuste o detalhe mostra quando o detalhe (`ajuste` + `lidoEm`) e a lista de pedidos discordam (módulo PURO). A
 * decisão usa os horários do SERVIDOR (`atualizadoEm` de cada pedido, `lidoEm` do detalhe), nunca a ordem em que as
 * respostas chegaram ao cache: uma resposta atrasada não desfaz um estado mais novo já confirmado. `refetch` diz qual
 * fonte está atrasada e precisa ser relida.
 *
 * - mesmo pedido nos dois: vale o `atualizadoEm` maior (processando → erro → processando de novo só avança);
 * - o detalhe tem um pedido que a lista não tem: a lista só vale se foi lida DEPOIS do detalhe (`listAfterDetail`: o
 *   pedido terminou ou foi descartado); senão, vale o detalhe e a lista é relida;
 * - a lista tem um pedido que o detalhe não tem: vale a lista se ele foi gravado depois da leitura do detalhe; senão, o
 *   detalhe (o pedido já tinha terminado) e a lista é relida.
 */

export interface AdjustSyncInput {
    detail: RecipeGenerationDto | null
    detailReadAt: string
    listed: RecipeGenerationDto | null
    listAfterDetail: boolean
}

export interface AdjustSyncResult {
    ajuste: RecipeGenerationDto | null
    refetch: "detail" | "list" | null
}

const time = (iso: string) => new Date(iso).getTime()
const same = (a: RecipeGenerationDto | null, b: RecipeGenerationDto | null) => (a === null || b === null ? a === b : a.id === b.id && a.status === b.status && a.atualizadoEm === b.atualizadoEm)

export function resolveAdjust({ detail, detailReadAt, listed, listAfterDetail }: AdjustSyncInput): AdjustSyncResult {
    if (same(detail, listed)) return { ajuste: detail, refetch: null }
    if (detail && listed) {
        if (time(listed.atualizadoEm) > time(detail.atualizadoEm)) return { ajuste: listed, refetch: "detail" }
        return { ajuste: detail, refetch: "list" }
    }
    if (detail) return listAfterDetail ? { ajuste: null, refetch: "detail" } : { ajuste: detail, refetch: "list" }
    return listed && time(listed.atualizadoEm) > time(detailReadAt) ? { ajuste: listed, refetch: "detail" } : { ajuste: null, refetch: "list" }
}
