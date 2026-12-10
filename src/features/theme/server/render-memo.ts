/**
 * Memória do processo para o que as rotas públicas da marca geram a partir do Tema (ícones do app instalado e logos
 * da página offline, FOM-9): leitura do storage + sharp uma vez por chave (versões do tema + variante), não a cada
 * pedido anônimo. Resultado degradado (arquivo enviado ilegível → o de fábrica) não fica guardado, para a próxima
 * chamada tentar o enviado de novo. Limitada às chaves mais recentes: a chave muda a cada troca no Tema.
 */

export interface MemoResult<T> {
    value: T
    /** `false` quando o valor é um substituto (falha no storage): devolvido, mas não guardado. */
    cacheable: boolean
}

export function createRenderMemo<T>(maxEntries = 16) {
    const entries = new Map<string, Promise<T>>()

    return {
        async get(key: string, produce: () => Promise<MemoResult<T>>): Promise<T> {
            const cached = entries.get(key)
            if (cached) return cached
            let cacheable = false
            const pending = produce().then((result) => {
                cacheable = result.cacheable
                return result.value
            })
            entries.set(key, pending)
            try {
                const value = await pending
                if (!cacheable) entries.delete(key)
                else if (entries.size > maxEntries) entries.delete(entries.keys().next().value as string)
                return value
            } catch (error) {
                entries.delete(key)
                throw error
            }
        },
        clear: () => entries.clear(),
        get size() {
            return entries.size
        },
    }
}

/** Chave estável pelo que muda o resultado: a primária e as versões dos arquivos (em ordem fixa). */
export function themeMemoKey(state: { primaria: string | null; versions: Partial<Record<string, string | null>> }, ...parts: string[]): string {
    const versions = Object.entries(state.versions)
        .filter(([, value]) => Boolean(value))
        .sort(([a], [b]) => a.localeCompare(b))
    return JSON.stringify([state.primaria ?? null, versions, ...parts])
}
