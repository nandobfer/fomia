const operations = ["pantry_read", "pantry_save", "receipt_save", "recipe_create", "recipe_adjust", "recipe_cook"] as const
type Operation = (typeof operations)[number]

function createCounters() {
    return new Map(operations.map((operation) => [operation, { total: 0, failures: 0, seconds: 0, active: 0 }]))
}

// O Next pode carregar o instrumentation e os handlers em bundles diferentes no mesmo processo.
const shared = globalThis as typeof globalThis & { fomiaOperations?: ReturnType<typeof createCounters> }

export function enableOperationMetrics() {
    return (shared.fomiaOperations ??= createCounters())
}

export async function measureOperation<T>(operation: Operation, run: () => Promise<T>, failed?: (result: T) => boolean): Promise<T> {
    const counter = shared.fomiaOperations?.get(operation)
    if (!counter) return run()
    const start = performance.now()
    counter.active++
    let failure = true
    try {
        const result = await run()
        failure = failed?.(result) ?? false
        return result
    } finally {
        counter.active--
        counter.total++
        if (failure) counter.failures++
        counter.seconds += (performance.now() - start) / 1000
    }
}
