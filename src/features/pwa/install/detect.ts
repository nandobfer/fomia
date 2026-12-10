/**
 * Convite à instalação (FOM-9): de que jeito este navegador instala o app. Módulo PURO (o ambiente entra por
 * parâmetro), testado sem DOM.
 *
 * - `installed`: aberto como app (standalone) ou já instalado nesta visita: nada a oferecer;
 * - `prompt`: Chrome/Edge guardaram o `beforeinstallprompt`: o botão abre o pedido do navegador;
 * - `ios`: iPhone/iPad no navegador: o botão mostra os passos do "Adicionar à Tela de Início";
 * - `none`: o navegador não oferece instalação (Firefox, Safari do Mac, critérios ainda não atendidos).
 */

export type InstallMode = "installed" | "prompt" | "ios" | "none"

/** Evento do Chrome/Edge (fora do `lib.dom`). */
export interface BeforeInstallPromptEvent extends Event {
    prompt: () => Promise<void>
    userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform?: string }>
}

/** Onde o script do `<head>` guarda o evento que chega antes da hidratação. */
export const EARLY_PROMPT_KEY = "__fomiaInstallPrompt"

export interface InstallEnvironment {
    /** `matchMedia("(display-mode: standalone)")` (ou `fullscreen`). */
    displayStandalone: boolean
    /** `navigator.standalone` (Safari do iOS aberto pela Tela de Início). */
    navigatorStandalone: boolean
    userAgent: string
    platform: string
    maxTouchPoints: number
    hasPrompt: boolean
    installed: boolean
}

export const isStandalone = (env: Pick<InstallEnvironment, "displayStandalone" | "navigatorStandalone">) => env.displayStandalone || env.navigatorStandalone

/** iPhone, iPod ou iPad — inclusive o iPad que se apresenta como Mac (`MacIntel` com toque). */
export function isIosDevice(env: Pick<InstallEnvironment, "userAgent" | "platform" | "maxTouchPoints">): boolean {
    if (/iPhone|iPad|iPod/i.test(env.userAgent)) return true
    return env.platform === "MacIntel" && env.maxTouchPoints > 1
}

export function installMode(env: InstallEnvironment): InstallMode {
    if (env.installed || isStandalone(env)) return "installed"
    if (env.hasPrompt) return "prompt"
    if (isIosDevice(env)) return "ios"
    return "none"
}

/** Script do `<head>`: guarda o `beforeinstallprompt` que chegar antes de o React montar o provedor. */
export const earlyInstallPromptScript = () =>
    `window.addEventListener("beforeinstallprompt",function(e){e.preventDefault();window[${JSON.stringify(EARLY_PROMPT_KEY)}]=e;});`
