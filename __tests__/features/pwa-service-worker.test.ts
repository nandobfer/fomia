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

function boot(version = "b1.abc", basePath = "", build = "b1") {
    const listeners: Record<string, Listener> = {}
    const windows = [{ postMessage: vi.fn() }, { postMessage: vi.fn() }]
    const store = new Map<string, Map<string, unknown>>([
        ["fomia-offline-old", new Map()],
        ["outro-app", new Map()],
    ])
    const cacheFor = (name: string) => {
        if (!store.has(name)) store.set(name, new Map())
        const entries = store.get(name)!
        return {
            add: vi.fn(async (request: { url: string }) => void entries.set(request.url, `offline:${request.url}`)),
            put: vi.fn(async (key: string | { url: string }, response: unknown) => {
                await putGate()
                entries.set(typeof key === "string" ? key : key.url, response)
            }),
            match: vi.fn(async (key: string | { url: string }) => entries.get(typeof key === "string" ? key : key.url)),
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
        clients: { claim: vi.fn(async () => undefined), matchAll: vi.fn(async () => windows) },
        location: { origin: "https://app.test" },
    }
    // Sem rede por padrão: cada teste diz o que a rede entrega.
    const fetch = vi.fn<(...args: unknown[]) => Promise<unknown>>(async () => {
        throw new TypeError("Failed to fetch")
    })
    let putGate: () => Promise<void> = async () => undefined
    class FakeRequest {
        constructor(
            public url: string,
            public init: unknown,
        ) {}
    }
    const FakeResponse = { error: () => "erro-de-rede" }
    new Function("self", "caches", "fetch", "Request", "Response", serviceWorkerSource(version, basePath, build))(self, caches, fetch, FakeRequest, FakeResponse)

    /** Dispara o evento; `settle` espera também o que foi preso por `waitUntil` (como o navegador). */
    async function dispatch(type: string, request?: FakeEvent["request"], settle = true) {
        const extended: Promise<unknown>[] = []
        let responded: Promise<unknown> | undefined
        listeners[type]!({ request, waitUntil: (promise) => void extended.push(promise), respondWith: (promise) => void (responded = promise) })
        const result = responded ? await responded : undefined
        if (settle) await Promise.all(extended)
        return { responded: result, intercepted: responded !== undefined, extended }
    }
    const holdPuts = (gate: () => Promise<void>) => void (putGate = gate)
    return { self, caches, store, fetch, dispatch, windows, holdPuts }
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
        // Avisa as abas abertas do build que assumiu (a tela de um build anterior oferece "Atualizar").
        for (const tab of sw.windows) expect(tab.postMessage).toHaveBeenCalledWith({ type: "fomia-sw-activated", build: "b1" })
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

    const response = (ok = true, cacheControl = "public, max-age=31536000, immutable") => {
        const body = { ok, headers: { get: (name: string) => (name === "Cache-Control" ? cacheControl : null) }, clone: () => body }
        return body
    }

    it("assets da casca (JS, CSS, fontes, marca): guardados ao chegar e servidos do cache quando a rede falha depois", async () => {
        const sw = boot()
        await sw.dispatch("install")
        const chunk = { mode: "no-cors", method: "GET", url: "https://app.test/_next/static/chunks/app.js" }
        const font = { mode: "cors", method: "GET", url: "https://app.test/_next/static/media/inter.woff2" }
        const brand = { mode: "no-cors", method: "GET", url: "https://app.test/brand/logo.svg" }
        const fresh = response()
        sw.fetch.mockResolvedValue(fresh)
        for (const request of [chunk, font, brand]) expect((await sw.dispatch("fetch", request)).responded).toBe(fresh)
        sw.fetch.mockReset().mockRejectedValue(new TypeError("Failed to fetch"))
        for (const request of [chunk, font, brand]) expect((await sw.dispatch("fetch", request)).responded).toBe(fresh)
        expect(sw.fetch).not.toHaveBeenCalled()
    })

    it("instalação pré-carrega a casca: primeira abertura com o HTML da rede e os assets indisponíveis abre do cache", async () => {
        const sw = boot()
        const html = (body: string) => ({ ok: true, text: async () => body })
        const assets = ["/_next/static/css/app.css", "/_next/static/chunks/main.js", "/_next/static/media/inter.woff2", "/brand/logo.svg"]
        sw.fetch.mockImplementation(async (...args: unknown[]) => {
            const target = String(args[0])
            if (target === "/") return html(`<link rel="stylesheet" href="${assets[0]}"><script src="${assets[1]}"></script><img src="/api/tema/assets/logo?v=1&amp;x=2"><a href="/minha-despensa">`)
            if (target === "/sign-in") return html(`<link rel="preload" href="${assets[2]}" as="font"><img src="${assets[3]}"><script src="https://cdn.outro.com/x.js"></script>`)
            return response()
        })
        await sw.dispatch("install")
        // Páginas públicas lidas sem cookie; o HTML não vai para o cache; só os arquivos públicos da casca.
        expect(sw.fetch).toHaveBeenCalledWith("/", { credentials: "omit", cache: "reload" })
        const cached = [...sw.store.get(`${PWA_CACHE_PREFIX}b1.abc`)!.keys()].sort()
        expect(cached).toEqual(["/offline.html?v=b1.abc", ...assets.map((path) => `https://app.test${path}`)].sort())
        // Primeira navegação depois de instalar: HTML chega, a rede falha para os assets, e eles saem do cache.
        sw.fetch.mockReset().mockRejectedValue(new TypeError("Failed to fetch"))
        for (const path of assets) {
            const result = await sw.dispatch("fetch", { mode: "no-cors", method: "GET", url: `https://app.test${path}` })
            expect((result.responded as { ok: boolean }).ok).toBe(true)
        }
        expect(sw.fetch).not.toHaveBeenCalled()
    })

    it("instalação sem rede para a pré-carga não falha: guarda a página offline e assume", async () => {
        const sw = boot()
        await sw.dispatch("install")
        expect([...sw.store.get(`${PWA_CACHE_PREFIX}b1.abc`)!.keys()]).toEqual(["/offline.html?v=b1.abc"])
        expect(sw.self.skipWaiting).toHaveBeenCalled()
    })

    it("gravação do asset presa ao evento: o evento só termina depois do cache.put; falha de escrita não derruba a resposta", async () => {
        const sw = boot()
        let release: () => void = () => undefined
        sw.holdPuts(() => new Promise<void>((resolve) => (release = resolve)))
        const fresh = response()
        sw.fetch.mockResolvedValue(fresh)
        const request = { mode: "no-cors", method: "GET", url: "https://app.test/_next/static/chunks/a.js" }
        const result = await sw.dispatch("fetch", request, false)
        expect(result.responded).toBe(fresh)
        expect(result.extended).toHaveLength(1)
        let settled = false
        void Promise.all(result.extended).then(() => (settled = true))
        await new Promise((resolve) => setTimeout(resolve, 5))
        expect(settled).toBe(false)
        release()
        await Promise.all(result.extended)
        expect(sw.store.get(`${PWA_CACHE_PREFIX}b1.abc`)?.has(request.url)).toBe(true)

        sw.holdPuts(async () => {
            throw new Error("QuotaExceededError")
        })
        const other = await sw.dispatch("fetch", { ...request, url: "https://app.test/_next/static/chunks/b.js" })
        expect(other.responded).toBe(fresh)
    })

    it("assets com subcaminho e respostas de erro: só o caminho do app, e erro não vai para o cache", async () => {
        const sw = boot("b1.abc", "/fomia")
        sw.fetch.mockResolvedValue(response(false))
        await sw.dispatch("fetch", { mode: "no-cors", method: "GET", url: "https://app.test/fomia/_next/static/a.js" })
        expect(sw.store.get(`${PWA_CACHE_PREFIX}b1.abc`)?.has("https://app.test/fomia/_next/static/a.js")).toBe(false)
        expect((await sw.dispatch("fetch", { mode: "no-cors", method: "GET", url: "https://app.test/_next/static/a.js" })).intercepted).toBe(false)
    })

    it("ícone do app: só a resposta imutável vai para o cache (o substituto temporário não)", async () => {
        const sw = boot()
        const icon = { mode: "no-cors", method: "GET", url: "https://app.test/api/tema/pwa-icon/192?v=x" }
        sw.fetch.mockResolvedValueOnce(response(true, "no-store"))
        await sw.dispatch("fetch", icon)
        expect(sw.store.get(`${PWA_CACHE_PREFIX}b1.abc`)?.has(icon.url)).toBe(false)
        sw.fetch.mockResolvedValueOnce(response())
        await sw.dispatch("fetch", icon)
        expect(sw.store.get(`${PWA_CACHE_PREFIX}b1.abc`)?.has(icon.url)).toBe(true)
    })

    it("API, dados, outras origens e o que não é GET passam direto pelo navegador", async () => {
        const sw = boot()
        for (const request of [
            { mode: "cors", method: "GET", url: "https://app.test/api/despensa/itens" },
            { mode: "cors", method: "GET", url: "https://app.test/api/tema/assets/logo?v=1" },
            { mode: "cors", method: "GET", url: "https://app.test/minha-despensa?_rsc=abc" },
            { mode: "no-cors", method: "GET", url: "https://cdn.outro.com/_next/static/x.js" },
            { mode: "no-cors", method: "POST", url: "https://app.test/_next/static/x.js" },
            { mode: "navigate", method: "POST", url: "https://app.test/api/auth/callback" },
        ]) {
            expect((await sw.dispatch("fetch", request)).intercepted).toBe(false)
        }
        expect(sw.fetch).not.toHaveBeenCalled()
    })

    it("versão inválida não vira código", () => {
        expect(() => serviceWorkerSource('x";alert(1);"')).toThrow()
        expect(() => serviceWorkerSource("b1.abc", "", 'x";alert(1);"')).toThrow()
        expect(safePwaVersion("../../x", "b1")).toBe("b1")
        expect(safePwaVersion("b2.k9", "b1")).toBe("b2.k9")
        expect(safePwaVersion(null, "b1")).toBe("b1")
    })
})
