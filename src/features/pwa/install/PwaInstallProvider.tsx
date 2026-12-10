"use client"

import { createContext, useCallback, useMemo, useState, useSyncExternalStore, type ReactNode } from "react"
import type { InstallMode } from "./detect"
import { installSnapshot, serverInstallSnapshot, subscribeInstall, takeInstallPrompt } from "./install-store"
import { IosInstallSteps } from "./IosInstallSteps"

export interface PwaInstallContextValue {
    mode: InstallMode
    /** Android/Chrome: abre o pedido do navegador; iOS: abre os passos. */
    install: () => void
}

export const PwaInstallContext = createContext<PwaInstallContextValue>({ mode: "none", install: () => undefined })

/**
 * Convite à instalação (FOM-9) para o app inteiro (layout raiz). Os passos do iPhone ficam aqui, fora do botão, para
 * sobreviverem ao menu que fecha ao tocar.
 */
export function PwaInstallProvider({ children }: { children: ReactNode }) {
    const mode = useSyncExternalStore(subscribeInstall, installSnapshot, serverInstallSnapshot)
    const [iosOpen, setIosOpen] = useState(false)

    const install = useCallback(() => {
        if (mode === "ios") {
            setIosOpen(true)
            return
        }
        if (mode !== "prompt") return
        const event = takeInstallPrompt()
        if (!event) return
        void event
            .prompt()
            .then(() => event.userChoice)
            .catch(() => undefined)
    }, [mode])

    const value = useMemo(() => ({ mode, install }), [mode, install])

    return (
        <PwaInstallContext.Provider value={value}>
            {children}
            <IosInstallSteps open={iosOpen} onOpenChange={setIosOpen} />
        </PwaInstallContext.Provider>
    )
}
