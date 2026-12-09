import type { InternalJobRunner } from "@nandobfer/integracoes/server"
import { cronsServer } from "@nandobfer/integracoes/crons/server"
import { ENGRAMIND_PENDING_WRITES_JOB_ID, PANTRY_CLEANUP_JOB_ID } from "../registry/jobs"

/**
 * Executores das rotinas internas do app (declaradas em `registry/jobs.ts`). Import dinâmico: o código de cada feature
 * só carrega quando a rotina roda. A verificação de status e as rotinas de custo de IA são da biblioteca.
 */
const APP_JOB_RUNNERS: Record<string, InternalJobRunner> = {
    [ENGRAMIND_PENDING_WRITES_JOB_ID]: async () => {
        const result = await (await import("@/features/engramind/server/pending-writes")).flushPendingWrites()
        return `${result.delivered} entregue(s), ${result.failed} recusada(s), ${result.remaining} na fila`
    },
    [PANTRY_CLEANUP_JOB_ID]: async () => {
        const result = await (await import("@/features/despensa/server/cleanup")).cleanupPantrySubmissions()
        return `${result.descartados} envio(s) descartado(s), ${result.parados} leitura(s) parada(s) marcada(s) como erro, ${result.fotosApagadas} foto(s) apagada(s), ${result.fotosPendentes} pendente(s)`
    },
}

export const cronsAdapter = cronsServer({ routesLabel: "/api/routines/*", jobs: APP_JOB_RUNNERS })

/**
 * Ganchos do app a cada tick de minuto do agendador, depois das rotinas (falha de um não interrompe os demais). Use
 * para trabalho que não é uma rotina configurável em Crons (ex.: andar uma fila do próprio processo).
 */
export const APP_SCHEDULER_TICK_HOOKS: readonly { failureMessage: string; run: (now: Date) => Promise<unknown> }[] = []
