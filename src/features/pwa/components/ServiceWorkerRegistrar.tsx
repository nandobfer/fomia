"use client"

import { useEffect, useRef } from "react"
import { toast } from "sonner"
import { APP_NAME } from "@/lib/app"
import { BASE_PATH, withBasePath } from "@/lib/base-path"
import { SERVICE_WORKER_PATH, SW_ACTIVATED_MESSAGE } from "../service-worker-source"

export const UPDATE_TOAST_ID = "fomia-nova-versao"
export const UPDATE_MESSAGE = `Nova versão do ${APP_NAME} disponível.`
export const UPDATE_ACTION = "Atualizar"

/**
 * Registra o service worker do app instalável (FOM-9), só no navegador e só em produção, numa URL estável (o servidor
 * monta a versão). O navegador confere o script a cada navegação; aqui também ao voltar ao app (`visibilitychange`,
 * como no Opex) e quando a versão do tema muda (tempo real do Tema). Se um build novo assumir com esta aba aberta (app
 * suspenso e reaberto), aparece "Atualizar": a recarga fica com a pessoa, sem perder o que estiver digitando. Fora de
 * produção, remove o que tenha sobrado (ex.: depois de um `next start` local), para não atrapalhar o `next dev`.
 */
export function ServiceWorkerRegistrar({ version, build, basePath = BASE_PATH }: { version: string; build: string; basePath?: string }) {
    const registration = useRef<Promise<ServiceWorkerRegistration | undefined> | null>(null)

    useEffect(() => {
        if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) return
        const container = navigator.serviceWorker
        const scriptPath = withBasePath(SERVICE_WORKER_PATH, basePath)
        if (process.env.NODE_ENV !== "production") {
            container
                .getRegistrations()
                .then((registrations) => registrations.filter((item) => item.active?.scriptURL.includes(scriptPath)).forEach((item) => void item.unregister()))
                .catch(() => undefined)
            return
        }
        // Sem service worker o app continua funcionando no navegador; só não fica instalável nem mostra a página offline.
        registration.current = container.register(scriptPath, { scope: withBasePath("/", basePath), updateViaCache: "none" }).catch(() => undefined)
        const check = () => void registration.current?.then((item) => item?.update()).catch(() => undefined)
        const onVisible = () => {
            if (document.visibilityState === "visible") check()
        }
        const onMessage = (event: MessageEvent) => {
            const data = event.data as { type?: unknown; build?: unknown } | null
            if (data?.type !== SW_ACTIVATED_MESSAGE || typeof data.build !== "string" || data.build === build) return
            toast(UPDATE_MESSAGE, { id: UPDATE_TOAST_ID, duration: Infinity, action: { label: UPDATE_ACTION, onClick: () => window.location.reload() } })
        }
        document.addEventListener("visibilitychange", onVisible)
        container.addEventListener("message", onMessage)
        return () => {
            document.removeEventListener("visibilitychange", onVisible)
            container.removeEventListener("message", onMessage)
        }
    }, [build, basePath])

    // Troca no Tema (cor ou arquivo): o layout recarrega com outra versão; o navegador busca o script novo.
    const first = useRef(true)
    useEffect(() => {
        if (first.current) {
            first.current = false
            return
        }
        void registration.current?.then((item) => item?.update()).catch(() => undefined)
    }, [version])
    return null
}
