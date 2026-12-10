"use client"

import { useContext } from "react"
import { PwaInstallContext, type PwaInstallContextValue } from "./PwaInstallProvider"

/** Estado do convite à instalação (`PwaInstallProvider` no layout raiz). */
export function usePwaInstall(): PwaInstallContextValue & { available: boolean } {
    const value = useContext(PwaInstallContext)
    return { ...value, available: value.mode === "prompt" || value.mode === "ios" }
}
