import { readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it, vi } from "vitest"
import { installModuleScriptLoader, isUnderBase, type ModuleLoaderScope } from "@/lib/camera-vision/worker-loader"

/**
 * Carga do WASM do MediaPipe no worker do segmentador. Em produção (build com webpack) o worker é clássico: lá
 * `importScripts` existe e executa o `vision_wasm_module_internal.js`, que é um ES module — `SyntaxError` que o
 * carregador do MediaPipe não trata. O desvio faz a URL do MediaPipe ir sempre pelo `self.import` (`import()` nativo),
 * sem atrapalhar o `importScripts` dos chunks do próprio webpack.
 */

const BASE = "https://app.test/vendor/mediapipe/r2/1.3.0"
const WASM_SCRIPT = `${BASE}/vision_wasm_module_internal.js`
const CHUNK = "https://app.test/_next/static/chunks/8784.js"

/** Mesmo contrato do carregador do MediaPipe 1.3.0 (`vision_bundle.mjs`): `importScripts`; em `TypeError`, `self.import`. */
async function mediapipeLoadScript(scope: ModuleLoaderScope, url: string) {
    if (typeof scope.importScripts !== "function") throw new Error("Fora de worker")
    try {
        scope.importScripts(url)
    } catch (error) {
        if (!(error instanceof TypeError)) throw error
        if (!scope.import) throw new Error("Sem self.import")
        await scope.import(url)
    }
}

/** Worker clássico: `importScripts` de um ES module dá `SyntaxError`; o de um chunk clássico só executa. */
function classicWorker() {
    const executed: string[] = []
    const scope: ModuleLoaderScope = {
        importScripts(...urls: string[]) {
            for (const url of urls) {
                if (url.startsWith(BASE)) throw new SyntaxError("Unexpected token 'export'")
                executed.push(url)
            }
        },
    }
    return { scope, executed }
}

const factory = () => "ModuleFactory"

describe("carga do WASM do MediaPipe no worker", () => {
    it("worker clássico: a URL do MediaPipe vai pelo self.import, preenche o ModuleFactory e nenhum SyntaxError escapa", async () => {
        const { scope, executed } = classicWorker()
        const importModule = vi.fn(async () => ({ default: factory }))
        installModuleScriptLoader(scope, isUnderBase(BASE), importModule)

        await expect(mediapipeLoadScript(scope, WASM_SCRIPT)).resolves.toBeUndefined()
        expect(importModule).toHaveBeenCalledWith(WASM_SCRIPT)
        expect(scope.ModuleFactory).toBe(factory)
        expect(executed).toEqual([])
    })

    it("chunk do webpack segue para o importScripts original, sem alteração", () => {
        const { scope, executed } = classicWorker()
        const importModule = vi.fn()
        installModuleScriptLoader(scope, isUnderBase(BASE), importModule)

        scope.importScripts?.(CHUNK)
        expect(executed).toEqual([CHUNK])
        expect(importModule).not.toHaveBeenCalled()
    })

    it("o importScripts original é chamado com o próprio escopo (como o global do worker exige)", () => {
        const calls: unknown[] = []
        const scope: ModuleLoaderScope = {
            importScripts(this: unknown) {
                calls.push(this)
            },
        }
        installModuleScriptLoader(scope, isUnderBase(BASE), vi.fn())
        scope.importScripts?.(CHUNK)
        expect(calls).toEqual([scope])
    })

    it("instalar de novo não embrulha duas vezes", () => {
        const { scope, executed } = classicWorker()
        installModuleScriptLoader(scope, isUnderBase(BASE), vi.fn())
        const first = scope.importScripts
        installModuleScriptLoader(scope, isUnderBase(BASE), vi.fn())
        expect(scope.importScripts).toBe(first)
        scope.importScripts?.(CHUNK)
        expect(executed).toEqual([CHUNK])
    })

    it("worker de módulo (importScripts lança TypeError): continua pelo self.import", async () => {
        const scope: ModuleLoaderScope = {
            importScripts() {
                throw new TypeError("Module scripts don't support importScripts().")
            },
        }
        const importModule = vi.fn(async () => ({ default: factory }))
        installModuleScriptLoader(scope, isUnderBase(BASE), importModule)

        await mediapipeLoadScript(scope, WASM_SCRIPT)
        expect(importModule).toHaveBeenCalledWith(WASM_SCRIPT)
        expect(scope.ModuleFactory).toBe(factory)
    })

    it("sem importScripts o instalador não cria um, e o self.import fica disponível", async () => {
        const scope: ModuleLoaderScope = {}
        const importModule = vi.fn(async () => ({ default: factory }))
        installModuleScriptLoader(scope, isUnderBase(BASE), importModule)

        expect(scope.importScripts).toBeUndefined()
        await scope.import?.(WASM_SCRIPT)
        expect(scope.ModuleFactory).toBe(factory)
    })

    it("segunda carga (GPU → CPU): o carregador apagou o ModuleFactory e ele volta pelo default do módulo", async () => {
        const { scope } = classicWorker()
        installModuleScriptLoader(scope, isUnderBase(BASE), async () => ({ default: factory }))
        await mediapipeLoadScript(scope, WASM_SCRIPT)
        delete scope.ModuleFactory
        await mediapipeLoadScript(scope, WASM_SCRIPT)
        expect(scope.ModuleFactory).toBe(factory)
    })

    it("isUnderBase aceita a base com ou sem barra e não confunde diretórios parecidos", () => {
        for (const base of [BASE, `${BASE}/`]) {
            const test = isUnderBase(base)
            expect(test(WASM_SCRIPT)).toBe(true)
            expect(test("https://app.test/vendor/mediapipe/r2/1.3.0x/a.js")).toBe(false)
            expect(test(CHUNK)).toBe(false)
        }
    })

    it("contrato do MediaPipe instalado: o carregador tenta importScripts e só cai no self.import em TypeError", () => {
        const bundle = readFileSync(join(process.cwd(), "node_modules/@mediapipe/tasks-vision/vision_bundle.mjs"), "utf8")
        expect(bundle).toMatch(/try\{importScripts\((\w+)\.toString\(\)\)\}catch\((\w+)\)\{if\(!\(\2 instanceof TypeError\)\)throw \2;\{let \w+=self\.import;/)
    })
})
