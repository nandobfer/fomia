import { describe, expect, it, vi } from "vitest"
import { PWA_CACHE_PREFIX, safePwaVersion, serviceWorkerSource } from "@/features/pwa/service-worker-source"

/**
 * Service worker do app instalável (FOM-9): executa o MESMO texto servido em `/sw.js` com um `self` simulado. Só a
 * página offline vai para o cache; só navegação é interceptada; nada da rede é gravado.
 */

type Listener = (event: FakeEvent) => void
interface FakeEvent {
    request?: { mode: string; method: string; url: string }
    waitUntil: (promise: Promise<unknown>) => void
    respondWith: (promise: Promise<unknown>) => void
}

function boot(version = "b1.abc", basePath = "") {
    const listeners: Record<string, Listener> = {}
    const store = new Map<string, Map<string, unknown>>([
        ["fomia-offline-old", new Map()],
        ["outro-app", new Map()],
    ])
    const cacheFor = (name: string) => {
        if (!store.has(name)) store.set(name, new Map())
        const entries = store.get(name)!
        return {
            add: vi.fn(async (request: { url: string }) => void entries.set(request.url, `offline:${request.url}`)),
            put: vi.fn(async (request: { url: string }, response: unknown) => void entries.set(request.url, response)),
            match: vi.fn(async (url: string) => entries.get(url)),
        }
    }
    const caches = {
        open: vi.fn(async (name: string) => cacheFor(name)),
        keys: vi.fn(async () => [...store.keys()]),
        delete: vi.fn(async (name: string) => store.delete(name)),
    }
    const self = {
        addEventListener: (type: string, listener: Listener) => void (listeners[type] = listener),
        skipWaiting: vi.fn(async () => undefined),
        clients: { claim: vi.fn(async () => undefined) },
    }
    const fetch = vi.fn()
    class FakeRequest {
        constructor(
            public url: string,
            public init: unknown,
        ) {}
    }
    const FakeResponse = { error: () => "erro-de-rede" }
    new Function("self", "caches", "fetch", "Request", "Response", serviceWorkerSource(version, basePath))(self, caches, fetch, FakeRequest, FakeResponse)

    async function dispatch(type: string, request?: FakeEvent["request"]) {
        let waited: Promise<unknown> | undefined
        let responded: Promise<unknown> | undefined
        listeners[type]!({ request, waitUntil: (promise) => void (waited = promise), respondWith: (promise) => void (responded = promise) })
        await waited
        return { responded: responded ? await responded : undefined, intercepted: responded !== undefined }
    }
    return { self, caches, store, fetch, dispatch }
}

describe("service worker do app instalável", () => {
    it("instalação: guarda só a página offline da versão (sem cache HTTP) e assume na hora", async () => {
        const sw = boot()
        await sw.dispatch("install")
        expect([...sw.store.get(`${PWA_CACHE_PREFIX}b1.abc`)!.keys()]).toEqual(["/offline.html?v=b1.abc"])
        expect(sw.self.skipWaiting).toHaveBeenCalled()
    })

    it("instalação com subcaminho: a página offline sai do subcaminho", async () => {
        const sw = boot("b1.abc", "/fomia")
        await sw.dispatch("install")
        expect([...sw.store.get(`${PWA_CACHE_PREFIX}b1.abc`)!.keys()]).toEqual(["/fomia/offline.html?v=b1.abc"])
    })

    it("ativação: apaga só os caches antigos do FomIA e assume as abas abertas", async () => {
        const sw = boot()
        await sw.dispatch("install")
        await sw.dispatch("activate")
        expect([...sw.store.keys()].sort()).toEqual([`${PWA_CACHE_PREFIX}b1.abc`, "outro-app"])
        expect(sw.self.clients.claim).toHaveBeenCalled()
    })

    it("navegação: rede primeiro, sem gravar a resposta no cache", async () => {
        const sw = boot()
        await sw.dispatch("install")
        sw.fetch.mockResolvedValue("pagina-da-rede")
        const result = await sw.dispatch("fetch", { mode: "navigate", method: "GET", url: "https://app.test/minha-despensa" })
        expect(result.responded).toBe("pagina-da-rede")
        expect([...sw.store.get(`${PWA_CACHE_PREFIX}b1.abc`)!.keys()]).toEqual(["/offline.html?v=b1.abc"])
    })

    it("navegação sem rede: a página offline guardada", async () => {
        const sw = boot()
        await sw.dispatch("install")
        sw.fetch.mockRejectedValue(new TypeError("Failed to fetch"))
        const result = await sw.dispatch("fetch", { mode: "navigate", method: "GET", url: "https://app.test/inicio" })
        expect(result.responded).toBe("offline:/offline.html?v=b1.abc")
    })

    it("sem página offline guardada: erro de rede, nunca tela em branco inventada", async () => {
        const sw = boot()
        sw.fetch.mockRejectedValue(new TypeError("Failed to fetch"))
        const result = await sw.dispatch("fetch", { mode: "navigate", method: "GET", url: "https://app.test/inicio" })
        expect(result.responded).toBe("erro-de-rede")
    })

    it("API, assets, envios e o que não é navegação passam direto pelo navegador", async () => {
        const sw = boot()
        for (const request of [
            { mode: "cors", method: "GET", url: "https://app.test/api/despensa/itens" },
            { mode: "no-cors", method: "GET", url: "https://app.test/_next/static/chunk.js" },
            { mode: "navigate", method: "POST", url: "https://app.test/api/auth/callback" },
        ]) {
            expect((await sw.dispatch("fetch", request)).intercepted).toBe(false)
        }
        expect(sw.fetch).not.toHaveBeenCalled()
    })

    it("versão inválida não vira código", () => {
        expect(() => serviceWorkerSource('x";alert(1);"')).toThrow()
        expect(safePwaVersion("../../x", "b1")).toBe("b1")
        expect(safePwaVersion("b2.k9", "b1")).toBe("b2.k9")
        expect(safePwaVersion(null, "b1")).toBe("b1")
    })
})
