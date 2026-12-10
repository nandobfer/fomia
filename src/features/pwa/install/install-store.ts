"use client"

import { EARLY_PROMPT_KEY, installMode, type BeforeInstallPromptEvent, type InstallMode } from "./detect"

/**
 * Estado do convite à instalação (FOM-9) fora do React, lido por `useSyncExternalStore`: o `beforeinstallprompt`
 * guardado (também o que chegou antes da hidratação, pelo script do `<head>`), o `appinstalled` e o modo standalone.
 * No servidor e na hidratação o modo é `none`: nada diverge.
 */

const STANDALONE_QUERY = "(display-mode: standalone)"

type EarlyWindow = Window & { [EARLY_PROMPT_KEY]?: BeforeInstallPromptEvent | null }

let deferred: BeforeInstallPromptEvent | null = null
let installed = false
let detach: (() => void) | null = null
const listeners = new Set<() => void>()

const notify = () => listeners.forEach((listener) => listener())

function standaloneMedia(): MediaQueryList | null {
    return typeof window.matchMedia === "function" ? window.matchMedia(STANDALONE_QUERY) : null
}

function attach() {
    if (detach) return
    const win = window as EarlyWindow
    deferred = win[EARLY_PROMPT_KEY] ?? null
    const onPrompt = (event: Event) => {
        event.preventDefault()
        deferred = event as BeforeInstallPromptEvent
        notify()
    }
    const onInstalled = () => {
        installed = true
        deferred = null
        win[EARLY_PROMPT_KEY] = null
        notify()
    }
    const media = standaloneMedia()
    window.addEventListener("beforeinstallprompt", onPrompt)
    window.addEventListener("appinstalled", onInstalled)
    media?.addEventListener?.("change", notify)
    detach = () => {
        window.removeEventListener("beforeinstallprompt", onPrompt)
        window.removeEventListener("appinstalled", onInstalled)
        media?.removeEventListener?.("change", notify)
    }
}

export function subscribeInstall(listener: () => void): () => void {
    attach()
    listeners.add(listener)
    return () => {
        listeners.delete(listener)
    }
}

export function installSnapshot(): InstallMode {
    const nav = navigator as Navigator & { standalone?: boolean }
    return installMode({
        displayStandalone: Boolean(standaloneMedia()?.matches),
        navigatorStandalone: nav.standalone === true,
        userAgent: nav.userAgent,
        platform: nav.platform ?? "",
        maxTouchPoints: nav.maxTouchPoints ?? 0,
        hasPrompt: deferred !== null,
        installed,
    })
}

export const serverInstallSnapshot = (): InstallMode => "none"

/** O pedido do navegador só serve uma vez: entrega e esquece (o navegador dispara outro se ainda puder instalar). */
export function takeInstallPrompt(): BeforeInstallPromptEvent | null {
    const event = deferred
    deferred = null
    ;(window as EarlyWindow)[EARLY_PROMPT_KEY] = null
    notify()
    return event
}

/** Volta ao estado inicial (testes). */
export function resetInstallStore() {
    detach?.()
    detach = null
    deferred = null
    installed = false
    listeners.clear()
}
