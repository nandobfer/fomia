/**
 * Carga do script do WASM do MediaPipe no worker do segmentador, igual no worker de módulo e no clássico.
 *
 * O carregador do MediaPipe (1.3.0) chama `importScripts(url)` e só cai em `self.import(url)` quando ela lança
 * `TypeError`, que é o que acontece num worker de módulo (Turbopack, no dev). O build com webpack gera um worker
 * clássico: lá `importScripts` executa `vision_wasm_module_internal.js`, que é um ES module, e o `SyntaxError` não é
 * tratado pelo carregador — o reconhecimento nunca carrega em produção. Por isso, para as URLs do MediaPipe,
 * `importScripts` passa a lançar `TypeError` e a carga vai sempre pelo `import()` nativo. As demais URLs (os chunks que
 * o próprio webpack carrega no worker clássico) seguem para o `importScripts` original.
 */

type ImportModule = (url: string) => Promise<unknown>

export interface ModuleLoaderScope {
    /** Usado pelo carregador do MediaPipe quando `importScripts` lança `TypeError`. */
    import?: ImportModule
    importScripts?: (...urls: string[]) => void
    ModuleFactory?: unknown
}

/** `import()` nativo, fora do alcance do bundler (que reescreveria o `import()` direto). */
const nativeImport: ImportModule = (url) => import(/* webpackIgnore: true */ /* turbopackIgnore: true */ url)

const WRAPPED = Symbol.for("fomia.camera-vision.importScripts")
type WrappedImportScripts = ((...urls: string[]) => void) & { [WRAPPED]?: true }

/** URLs servidas abaixo de `base` (o diretório do WASM do MediaPipe, absoluto, com ou sem barra no fim). */
export const isUnderBase = (base: string) => {
    const prefix = base.endsWith("/") ? base : `${base}/`
    return (url: string) => url.startsWith(prefix)
}

export function installModuleScriptLoader(scope: ModuleLoaderScope, isMediapipeUrl: (url: string) => boolean, importModule: ImportModule = nativeImport) {
    /**
     * O carregador apaga `ModuleFactory` depois de criar cada tarefa, e um segundo `import()` do mesmo arquivo não o
     * executa de novo: a fábrica volta pelo `default` do módulo (necessário na segunda tarefa, ex.: GPU → CPU).
     */
    scope.import = async (url: string) => {
        const loaded = (await importModule(url)) as { default?: unknown }
        scope.ModuleFactory ??= loaded.default
        return loaded
    }

    const current = scope.importScripts as WrappedImportScripts | undefined
    if (typeof current !== "function" || current[WRAPPED]) return
    const original = current.bind(scope)
    const wrapped: WrappedImportScripts = (...urls: string[]) => {
        if (urls.length > 0 && urls.every(isMediapipeUrl)) throw new TypeError("Script do MediaPipe carregado por import()")
        original(...urls)
    }
    wrapped[WRAPPED] = true
    scope.importScripts = wrapped
}
