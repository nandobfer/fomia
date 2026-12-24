/**
 * Instrumentation do Next.js — executa uma vez quando o servidor inicia.
 *
 * O app roda em processo Node persistente (local ou Docker, `output: "standalone"`): inicia o agendador interno das
 * rotinas (Integrações › Crons) com tick a cada minuto. A rota `/api/routines/scheduler-tick` executa o MESMO motor sob
 * demanda. Numa prévia (`APP_PREVIEW=1`, banco compartilhado com a produção) o `startCronScheduler` não liga o tick.
 *
 * Os `import()` ficam DENTRO do `if` de `NEXT_RUNTIME === "nodejs"`: o Webpack também compila este arquivo para o
 * runtime edge e só descarta o ramo inteiro quando a condição envolve o bloco; com um `return` antecipado, ele segue os
 * imports e falha ao resolver `child_process`/`fs` no bundle edge.
 */
export async function register() {
    if (process.env.NEXT_RUNTIME === "nodejs") {
        const { isProductionInstance } = await import("@/lib/instance")
        if (isProductionInstance()) {
            const { startMetricsServer } = await import("@/lib/observability/prometheus")
            startMetricsServer()
        }
        // Central de integrações (`@nandobfer/integracoes`): o runtime do app é configurado no import.
        const { startCronScheduler } = await import("@/lib/integrations/scheduler")
        startCronScheduler()
    }
}
