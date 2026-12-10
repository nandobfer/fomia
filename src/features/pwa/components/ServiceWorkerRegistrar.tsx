"use client"

import { useEffect } from "react"
import { BASE_PATH, withBasePath } from "@/lib/base-path"
import { SERVICE_WORKER_PATH } from "../service-worker-source"

/**
 * Registra o service worker do app instalável (FOM-9), só no navegador e só em produção. A versão (build + carimbo do
 * tema) vai na URL: um deploy ou uma troca no Tema muda a URL, e o navegador instala o service worker novo. Fora de
 * produção, remove o que tenha sobrado (ex.: depois de um `next start` local), para não atrapalhar o `next dev`.
 */
export function ServiceWorkerRegistrar({ version, basePath = BASE_PATH }: { version: string; basePath?: string }) {
    useEffect(() => {
        if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) return
        const container = navigator.serviceWorker
        const scriptPath = withBasePath(SERVICE_WORKER_PATH, basePath)
        if (process.env.NODE_ENV !== "production") {
            container
                .getRegistrations()
                .then((registrations) => registrations.filter((registration) => registration.active?.scriptURL.includes(scriptPath)).forEach((registration) => void registration.unregister()))
                .catch(() => undefined)
            return
        }
        // Sem service worker o app continua funcionando no navegador; só não fica instalável nem mostra a página offline.
        container.register(`${scriptPath}?v=${encodeURIComponent(version)}`, { scope: withBasePath("/", basePath), updateViaCache: "none" }).catch(() => undefined)
    }, [version, basePath])
    return null
}
