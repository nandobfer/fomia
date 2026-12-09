import type { memoryModel } from "./memory-model"

type MemoryModel = ReturnType<typeof memoryModel>

/**
 * Transação em memória para os testes de serviço: guarda o estado dos modelos e desfaz tudo se `work` lançar (o mesmo
 * "tudo ou nada" do `withTransaction` do MongoDB).
 */
export function memoryTransaction(...models: MemoryModel[]) {
    return async <T>(work: (session: unknown) => Promise<T>): Promise<T> => {
        const snapshots = models.map((model) => model.snapshot())
        try {
            return await work({})
        } catch (error) {
            models.forEach((model, index) => model.restore(snapshots[index]!))
            throw error
        }
    }
}
