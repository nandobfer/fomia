const hostname = "fomia.nandoburgos.dev"
const origin = `https://${hostname}`
const website = "025c1ef9-bb5c-4293-a348-c905391cef52"
const pages = ["/", "/sign-in", "/sign-up", "/termos", "/privacidade", "/inicio", "/minha-despensa", "/receitas", "/receitas/detalhe"] as const
type Page = (typeof pages)[number]
const events = {
    "despensa-leitura-solicitada": "/minha-despensa",
    "despensa-conferencia-salva": "/minha-despensa",
    "despensa-nota-concluida": "/minha-despensa",
    "receita-solicitada": "/receitas",
    "receita-ajuste-solicitado": "/receitas/detalhe",
    "receita-cozinhada": "/receitas/detalhe",
} as const satisfies Record<string, Page>
type ProductEvent = keyof typeof events
type Tracker = { track: (payload: Record<string, string>) => Promise<void> }
let tracker: Promise<Tracker | undefined> | undefined

function loadTracker() {
    return new Promise<Tracker | undefined>((resolve) => {
        const script = document.createElement("script")
        script.src = "https://analytics.nandoburgos.dev/script.js"
        script.async = true
        script.referrerPolicy = "no-referrer"
        script.dataset.websiteId = website
        script.dataset.domains = hostname
        script.dataset.autoTrack = "false"
        script.dataset.excludeSearch = "true"
        script.dataset.excludeHash = "true"
        script.dataset.doNotTrack = "true"
        script.onload = () => resolve((window as Window & { umami?: Tracker }).umami)
        script.onerror = () => resolve(undefined)
        document.head.appendChild(script)
    })
}

// O objeto explícito substitui o payload automático do Umami (título, URL e referência do navegador).
function send(page: Page, name?: ProductEvent) {
    const payload = { website, hostname, url: origin + page, title: "FomIA", referrer: "", ...(name && { name }) }
    void tracker?.then((client) => client?.track(payload)).catch(() => undefined)
}

// Só o layout de produção inicializa o script, na primeira página permitida.
export function trackNavigation(pathname: string) {
    if (window.location.origin !== origin) return
    const path = pathname.split(/[?#]/, 1)[0]
    const page = /^\/receitas\/[^/]+$/.test(path) ? "/receitas/detalhe" : pages.find((item) => item === path)
    if (!page) return
    tracker ??= loadTracker()
    send(page)
}

export function trackProductEvent(name: ProductEvent) {
    if (Object.hasOwn(events, name)) send(events[name], name)
}
