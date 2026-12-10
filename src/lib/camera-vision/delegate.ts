/**
 * Escolha do delegado (GPU ou CPU) do segmentador pelos quadros reais da prévia: um quadro sintético não mede o custo
 * de verdade (a GPU emulada em software, ou a leitura do bitmap vindo da página, pode levar segundos). Cada worker roda
 * um delegado só (o carregador do MediaPipe não cria uma segunda tarefa no mesmo worker): a troca é um worker novo.
 */

/** Mediana acima disto por quadro: a GPU fica para trás e o motor passa para a CPU. */
export const GPU_SLOW_MS = 300
/** Quadros medidos antes de decidir (o primeiro, que compila os shaders, fica fora). */
export const DELEGATE_SAMPLES = 3
/** Um quadro (depois do primeiro) acima disto já decide: GPU emulada, sem esperar as outras medidas. */
export const GPU_HOPELESS_MS = 1500

export const median = (values: readonly number[]) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)] ?? 0

/**
 * Tempo dos quadros da GPU: `null` enquanto mede (inclusive o primeiro, ignorado); depois, se está lenta. Decide uma
 * vez por worker.
 */
export function gpuSpeedProbe() {
    const samples: number[] = []
    let skipped = false
    let decided = false
    return (ms: number): boolean | null => {
        if (decided) return null
        if (!skipped) {
            skipped = true
            return null
        }
        samples.push(ms)
        if (ms > GPU_HOPELESS_MS) {
            decided = true
            return true
        }
        if (samples.length < DELEGATE_SAMPLES) return null
        decided = true
        return median(samples) > GPU_SLOW_MS
    }
}
