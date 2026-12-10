"use client"

import type { ReactNode } from "react"
import { AlertTriangle, Loader2, RotateCw } from "lucide-react"
import { Button } from "@/components/ui/button"
import { PANTRY_MESSAGES } from "../constants"

/** Faixa "Lendo o envio…": ocupa o lugar do envio enquanto a IA lê; a lista continua visível abaixo. */
export function ComposerReading() {
    return (
        <div role="status" className="flex items-center gap-3 px-4 py-4 text-sm">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-primary/15 text-primary">
                <Loader2 className="h-5 w-5 animate-spin motion-reduce:animate-none" aria-hidden />
            </span>
            Lendo o envio… isso pode levar alguns segundos.
        </div>
    )
}

/** Faixa de erro da leitura, com "Tentar novamente" (texto e fotos ficam no envio). */
export function ComposerReadError({ disabled, onRetry }: { disabled: boolean; onRetry: () => void }) {
    return (
        <div role="alert" className="flex flex-col gap-3 border-b border-destructive/30 bg-destructive/10 px-4 py-3 text-sm sm:flex-row sm:items-center sm:justify-between">
            <p className="flex items-center gap-2 font-medium text-destructive">
                <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden />
                {PANTRY_MESSAGES.readFailed}
            </p>
            <Button type="button" variant="outline" className="h-11 w-full sm:w-auto md:h-9" disabled={disabled} onClick={onRetry}>
                <RotateCw className="mr-2 h-3.5 w-3.5" aria-hidden />
                Tentar novamente
            </Button>
        </div>
    )
}

/** Aviso fixo no topo do envio (nenhum item identificado, agente indisponível ou produto escaneado aguardando). */
export function ComposerNotice({ children }: { children: ReactNode }) {
    return (
        <p role="status" className="border-b border-warning/40 bg-warning/10 px-4 py-3 text-sm">
            {children}
        </p>
    )
}
