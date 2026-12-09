import { HEALTH_CHECK_JOB_ID, type CronJobDeclaration } from "@nandobfer/integracoes"
import { HEALTH_CHECK_JOB } from "@nandobfer/integracoes/crons"
import { AI_CRON_JOBS } from "@nandobfer/integracoes/ia"

/**
 * Rotinas internas do app (integração Crons), na ordem em que aparecem na tela. Módulo PURO: ids, padrão e
 * capacidades de cada rotina. Os executores ficam em `../adapters/crons.server.ts`. As rotinas da biblioteca
 * (verificação de status e as de custo de IA) entram pelo próprio id, só para manter a ordem.
 *
 * Rotina nova: declare aqui e registre o executor em `APP_JOB_RUNNERS`.
 */

export { HEALTH_CHECK_JOB_ID }

/** Entrega das gravações de memória que o Engramind não aceitou (fila `engramind_pending_writes`). */
export const ENGRAMIND_PENDING_WRITES_JOB_ID = "engramind-entregar-pendencias"

/** Descarte diário dos envios abandonados da Minha despensa (e das fotos deles). */
export const PANTRY_CLEANUP_JOB_ID = "despensa-limpar-envios"

const internal = (id: string, label: string, schedule: CronJobDeclaration["job"]["schedule"], enabled: boolean, capabilities?: CronJobDeclaration["capabilities"]): CronJobDeclaration => ({
    job: { id, label, kind: "internal", schedule, enabled },
    ...(capabilities ? { capabilities } : {}),
})

export const APP_CRON_JOBS: readonly CronJobDeclaration[] = [
    HEALTH_CHECK_JOB,
    internal(ENGRAMIND_PENDING_WRITES_JOB_ID, "Entregar as memórias pendentes no Engramind", { type: "interval", minutes: 1 }, true),
    internal(PANTRY_CLEANUP_JOB_ID, "Descartar os envios abandonados da Minha despensa", { type: "daily", time: "03:30" }, true),
    ...AI_CRON_JOBS,
]
