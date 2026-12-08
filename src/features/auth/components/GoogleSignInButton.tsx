"use client"

import { Loader2 } from "lucide-react"
import { Button } from "@/components/ui/button"

/** "Entrar com Google" (aparece só com o método ligado e configurado na integração Autenticação). */
export function GoogleSignInButton({ pending, disabled, onClick }: { pending: boolean; disabled?: boolean; onClick: () => void }) {
    return (
        <Button type="button" variant="outline" className="w-full bg-transparent" disabled={disabled || pending} onClick={onClick}>
            {pending ? (
                <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
                <svg viewBox="0 0 24 24" aria-hidden="true" className="h-4 w-4">
                    <path fill="currentColor" d="M21.35 11.1H12v2.98h5.35c-.23 1.4-1.66 4.1-5.35 4.1-3.22 0-5.85-2.67-5.85-5.96S8.78 6.26 12 6.26c1.83 0 3.06.78 3.76 1.45l2.57-2.47C16.7 3.72 14.56 2.8 12 2.8 6.92 2.8 2.8 6.92 2.8 12s4.12 9.2 9.2 9.2c5.31 0 8.83-3.73 8.83-8.99 0-.6-.07-1.06-.15-1.51Z" />
                </svg>
            )}
            Entrar com Google
        </Button>
    )
}
