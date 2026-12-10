/**
 * @vitest-environment happy-dom
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react"
import type { ReactNode } from "react"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"

/**
 * App instalável (FOM-9) no navegador: registro do service worker, cor da barra do sistema, convite à instalação
 * ("Instalar app" no menu e na landing), o logo da casca levando à landing e as áreas seguras das telas fora da casca.
 */

const toastMock = vi.hoisted(() => Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn(), dismiss: vi.fn() }))
vi.mock("sonner", () => ({ toast: toastMock, Toaster: () => null }))

vi.mock("next/navigation", () => ({
    usePathname: () => "/inicio",
    useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn(), prefetch: vi.fn(), back: vi.fn() }),
    useSearchParams: () => new URLSearchParams(),
}))

const { ServiceWorkerRegistrar } = await import("@/features/pwa/components/ServiceWorkerRegistrar")
const { ThemeColorSync } = await import("@/features/pwa/components/ThemeColorSync")
const { PwaInstallProvider } = await import("@/features/pwa/install/PwaInstallProvider")
const { installMode, isIosDevice, EARLY_PROMPT_KEY } = await import("@/features/pwa/install/detect")
const { resetInstallStore } = await import("@/features/pwa/install/install-store")
const { SidebarFooter } = await import("@/features/layout/components/sidebar/SidebarFooter")
const { LandingHeader } = await import("@/features/landing/components/LandingHeader")
const { AppLayoutShell } = await import("@/features/layout/components/AppLayoutShell")
const { AuthFrame } = await import("@/features/auth/components/AuthFrame")
const { PublicLegalPage } = await import("@/features/legal/components/PublicLegalPage")
const { LandingFooter } = await import("@/features/landing/components/LandingFooter")
const { default: NotFound } = await import("@/app/not-found")

const ENV = { displayStandalone: false, navigatorStandalone: false, userAgent: "Mozilla/5.0 (Linux; Android 14) Chrome/130", platform: "Linux armv8l", maxTouchPoints: 5, hasPrompt: false, installed: false }
const IPHONE_UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1"

function promptEvent() {
    const event = new Event("beforeinstallprompt", { cancelable: true }) as Event & { prompt: ReturnType<typeof vi.fn>; userChoice: Promise<{ outcome: string }> }
    event.prompt = vi.fn(async () => undefined)
    event.userChoice = Promise.resolve({ outcome: "accepted" })
    return event
}

const withInstall = (node: ReactNode) => render(<PwaInstallProvider>{node}</PwaInstallProvider>)
const CTAS = { primary: { label: "Começar agora", href: "/sign-up" }, secondary: { label: "Entrar", href: "/sign-in" } }
const LOGOS = { dark: "/brand/logo.svg", light: "/brand/logo-claro.svg" }

let userAgent: string
let standalone: boolean

beforeEach(() => {
    userAgent = ENV.userAgent
    standalone = false
    vi.spyOn(navigator, "userAgent", "get").mockImplementation(() => userAgent)
    vi.spyOn(window, "matchMedia").mockImplementation(
        (query: string) => ({ matches: query.includes("standalone") && standalone, media: query, addEventListener: vi.fn(), removeEventListener: vi.fn() }) as unknown as MediaQueryList,
    )
})

afterEach(() => {
    cleanup()
    resetInstallStore()
    vi.restoreAllMocks()
    vi.unstubAllEnvs()
    delete (window as unknown as Record<string, unknown>)[EARLY_PROMPT_KEY]
})

describe("convite à instalação: regra", () => {
    it("instalado vence tudo; depois o pedido do navegador; depois o iPhone; senão nada", () => {
        expect(installMode({ ...ENV, hasPrompt: true, displayStandalone: true })).toBe("installed")
        expect(installMode({ ...ENV, navigatorStandalone: true, userAgent: IPHONE_UA })).toBe("installed")
        expect(installMode({ ...ENV, hasPrompt: true, installed: true })).toBe("installed")
        expect(installMode({ ...ENV, hasPrompt: true })).toBe("prompt")
        expect(installMode({ ...ENV, userAgent: IPHONE_UA })).toBe("ios")
        expect(installMode(ENV)).toBe("none")
    })

    it("iPad que se apresenta como Mac conta como iOS; o Mac de verdade não", () => {
        expect(isIosDevice({ userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)", platform: "MacIntel", maxTouchPoints: 5 })).toBe(true)
        expect(isIosDevice({ userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)", platform: "MacIntel", maxTouchPoints: 0 })).toBe(false)
    })
})

describe("Instalar app", () => {
    it("sem pedido do navegador e fora do iPhone: o item não aparece", () => {
        withInstall(<SidebarFooter collapsed={false} ownerName="Ana Lima" />)
        expect(screen.queryByRole("button", { name: "Instalar app" })).toBeNull()
    })

    it("Android: o beforeinstallprompt mostra o item; o toque abre o pedido do navegador e o evento é usado uma vez", async () => {
        withInstall(<SidebarFooter collapsed={false} ownerName="Ana Lima" />)
        const event = promptEvent()
        await act(async () => void window.dispatchEvent(event))
        expect(event.defaultPrevented).toBe(true)
        fireEvent.click(screen.getByRole("button", { name: "Instalar app" }))
        expect(event.prompt).toHaveBeenCalledTimes(1)
        await act(async () => undefined)
        expect(screen.queryByRole("button", { name: "Instalar app" })).toBeNull()
    })

    it("pedido que chegou antes da hidratação (script do head) também vale", async () => {
        ;(window as unknown as Record<string, unknown>)[EARLY_PROMPT_KEY] = promptEvent()
        withInstall(<SidebarFooter collapsed={false} ownerName="Ana Lima" />)
        await act(async () => undefined)
        expect(screen.getByRole("button", { name: "Instalar app" })).toBeTruthy()
    })

    it("depois do appinstalled o item some", async () => {
        withInstall(<SidebarFooter collapsed={false} ownerName="Ana Lima" />)
        await act(async () => void window.dispatchEvent(promptEvent()))
        await act(async () => void window.dispatchEvent(new Event("appinstalled")))
        expect(screen.queryByRole("button", { name: "Instalar app" })).toBeNull()
    })

    it("aberto como app (standalone): nada a oferecer", async () => {
        standalone = true
        withInstall(<SidebarFooter collapsed={false} ownerName="Ana Lima" />)
        await act(async () => void window.dispatchEvent(promptEvent()))
        expect(screen.queryByRole("button", { name: "Instalar app" })).toBeNull()
    })

    it("iPhone: o toque abre os passos do Adicionar à Tela de Início", async () => {
        userAgent = IPHONE_UA
        withInstall(<SidebarFooter collapsed={false} ownerName="Ana Lima" />)
        await act(async () => undefined)
        fireEvent.click(screen.getByRole("button", { name: "Instalar app" }))
        expect(screen.getByRole("dialog", { name: "Instalar o FomIA no iPhone" })).toBeTruthy()
        const steps = screen.getByTestId("ios-install-steps").textContent ?? ""
        expect(steps).toContain("Compartilhar")
        expect(steps).toContain("Adicionar à Tela de Início")
    })

    it("landing: o item aparece no topo e, no menu do celular, os passos sobrevivem ao menu que fecha", async () => {
        userAgent = IPHONE_UA
        withInstall(<LandingHeader ctas={CTAS} nav={[]} logos={LOGOS} />)
        await act(async () => undefined)
        expect(screen.getAllByRole("button", { name: "Instalar app" })).toHaveLength(1)
        fireEvent.click(screen.getByRole("button", { name: "Abrir menu" }))
        const buttons = screen.getAllByRole("button", { name: "Instalar app" })
        expect(buttons).toHaveLength(2)
        fireEvent.click(buttons[1]!)
        expect(screen.getByRole("dialog", { name: "Instalar o FomIA no iPhone" })).toBeTruthy()
        // O menu fechou (o botão volta a "Abrir menu", inerte atrás do painel) e os passos continuam abertos.
        expect(screen.getByRole("button", { name: "Abrir menu", hidden: true })).toBeTruthy()
    })
})

describe("registro do service worker", () => {
    function stubContainer() {
        const unregister = vi.fn(async () => true)
        const update = vi.fn(async () => undefined)
        const target = new EventTarget()
        const container = {
            register: vi.fn(async () => ({ update })),
            addEventListener: target.addEventListener.bind(target),
            removeEventListener: target.removeEventListener.bind(target),
            emit: (data: unknown) => target.dispatchEvent(new MessageEvent("message", { data })),
            getRegistrations: vi.fn(async () => [{ active: { scriptURL: "https://app.test/sw.js?v=old" }, unregister }, { active: { scriptURL: "https://app.test/outro.js" }, unregister: vi.fn() }]),
        }
        Object.defineProperty(navigator, "serviceWorker", { value: container, configurable: true })
        return { container, unregister, update }
    }
    const setVisibility = (state: "visible" | "hidden") => {
        Object.defineProperty(document, "visibilityState", { configurable: true, get: () => state })
        document.dispatchEvent(new Event("visibilitychange"))
    }
    afterEach(() => void Reflect.deleteProperty(navigator, "serviceWorker"))

    it("produção: registra na URL estável, no escopo do app e sem cache HTTP do script", () => {
        vi.stubEnv("NODE_ENV", "production")
        const { container } = stubContainer()
        render(<ServiceWorkerRegistrar version="b1.abc" build="b1" basePath="/fomia" />)
        expect(container.register).toHaveBeenCalledWith("/fomia/sw.js", { scope: "/fomia/", updateViaCache: "none" })
    })

    it("app reaberto (volta ao primeiro plano) e troca no Tema: confere o script de novo no servidor", async () => {
        vi.stubEnv("NODE_ENV", "production")
        const { update } = stubContainer()
        const view = render(<ServiceWorkerRegistrar version="b1.abc" build="b1" basePath="" />)
        await act(async () => undefined)
        expect(update).not.toHaveBeenCalled()
        setVisibility("hidden")
        setVisibility("visible")
        await act(async () => undefined)
        expect(update).toHaveBeenCalledTimes(1)
        view.rerender(<ServiceWorkerRegistrar version="b1.xyz" build="b1" basePath="" />)
        await act(async () => undefined)
        expect(update).toHaveBeenCalledTimes(2)
    })

    it("build novo assumiu com esta aba aberta: oferece Atualizar (recarga só pela pessoa); mesmo build, nada", async () => {
        vi.stubEnv("NODE_ENV", "production")
        const { container } = stubContainer()
        render(<ServiceWorkerRegistrar version="b1.abc" build="b1" basePath="" />)
        await act(async () => undefined)
        container.emit({ type: "fomia-sw-activated", build: "b1" })
        expect(toastMock).not.toHaveBeenCalled()
        container.emit({ type: "fomia-sw-activated", build: "b2" })
        const options = { id: "fomia-nova-versao", duration: Infinity, action: expect.objectContaining({ label: "Atualizar" }) }
        expect(toastMock).toHaveBeenCalledWith("Nova versão do FomIA disponível.", expect.objectContaining(options))
    })

    it("fora de produção: não registra e remove o service worker que tenha sobrado", async () => {
        const { container, unregister } = stubContainer()
        render(<ServiceWorkerRegistrar version="b1.abc" build="b1" basePath="" />)
        await act(async () => undefined)
        expect(container.register).not.toHaveBeenCalled()
        expect(unregister).toHaveBeenCalledTimes(1)
    })

    it("sem suporte a service worker: não quebra", () => {
        vi.stubEnv("NODE_ENV", "production")
        expect(() => render(<ServiceWorkerRegistrar version="b1.abc" build="b1" />)).not.toThrow()
    })
})

describe("cor da barra do sistema", () => {
    it("segue o modo da pessoa e acompanha a troca Claro/Escuro", async () => {
        const meta = document.createElement("meta")
        meta.name = "theme-color"
        meta.content = "#000000"
        document.head.appendChild(meta)
        document.documentElement.dataset.themeMode = "dark"
        render(<ThemeColorSync colors={{ light: "#FCF9F8", dark: "#150A06" }} />)
        expect(meta.content).toBe("#150A06")
        await act(async () => void (document.documentElement.dataset.themeMode = "light"))
        expect(meta.content).toBe("#FCF9F8")
        meta.remove()
    })
})

describe("logo da casca leva à landing (decisão do dono, FOM-9)", () => {
    it("o link da marca aponta para a página de apresentação, não para /inicio", async () => {
        render(
            <QueryClientProvider client={new QueryClient()}>
                <AppLayoutShell userName="Ana Lima" permissions={["*"]} iconUrl="/brand/icone.svg">
                    <p>conteúdo</p>
                </AppLayoutShell>
            </QueryClientProvider>,
        )
        await act(async () => undefined)
        const brand = screen.getAllByRole("link", { name: /FomIA/ })
        expect(brand.length).toBeGreaterThan(0)
        for (const link of brand) expect(link.getAttribute("href")).toBe("/")
    })
})

describe("áreas seguras das telas fora da casca", () => {
    const insets = (element: Element | null) => element?.className ?? ""

    it("topo fixo e menu do celular da landing: respiro lateral ou o notch em paisagem, nos dois lados e em cada largura", () => {
        render(<LandingHeader ctas={CTAS} nav={[]} logos={LOGOS} />)
        fireEvent.click(screen.getByRole("button", { name: "Abrir menu" }))
        for (const element of [screen.getByTestId("landing-header-bar"), screen.getByTestId("landing-mobile-menu-body")]) {
            const classes = insets(element)
            for (const side of ["left", "right"]) {
                const prefix = side === "left" ? "pl" : "pr"
                expect(classes).toContain(`${prefix}-[max(1rem,env(safe-area-inset-${side}))]`)
                expect(classes).toContain(`sm:${prefix}-[max(1.5rem,env(safe-area-inset-${side}))]`)
                expect(classes).toContain(`lg:${prefix}-[max(2.5rem,env(safe-area-inset-${side}))]`)
            }
            expect(classes).not.toMatch(/(^|\s)px-4(\s|$)/)
        }
    })

    it("entrada, termos, não encontrada e rodapé da landing reservam notch e barra de gestos sem mudar o respiro", () => {
        render(
            <>
                <AuthFrame>
                    <p>form</p>
                </AuthFrame>
                <PublicLegalPage title="Termos de uso" legal={null} pick="termosDeUso" />
                <LandingFooter signedIn={false} tagline="frase" signInLabel="Entrar" logos={LOGOS} />
                <NotFound />
            </>,
        )
        const auth = insets(screen.getByTestId("auth-frame"))
        expect(auth).toContain("pt-[max(2.5rem,env(safe-area-inset-top))]")
        expect(auth).toContain("pb-[max(2.5rem,env(safe-area-inset-bottom))]")
        expect(auth).toContain("pl-[max(1rem,env(safe-area-inset-left))]")
        const legal = insets(screen.getByTestId("public-legal-page"))
        expect(legal).toContain("pt-[max(2.5rem,env(safe-area-inset-top))]")
        expect(legal).toContain("md:pr-[max(2rem,env(safe-area-inset-right))]")
        expect(insets(screen.getByTestId("landing-footer"))).toContain("pb-[max(3rem,env(safe-area-inset-bottom))]")
        expect(insets(screen.getByRole("heading", { name: "Página não encontrada" }).closest("main"))).toContain("pb-[max(3rem,env(safe-area-inset-bottom))]")
    })
})
