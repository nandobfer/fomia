"use client"

import type { ReactNode } from "react"
import type { Session } from "next-auth"
import { SessionProvider } from "next-auth/react"

/**
 * Sessão do Auth.js no navegador. A sessão inicial vem do servidor (layout raiz), então a tela já nasce
 * sabendo se há login. Sem refetch ao focar a janela.
 */
export function AuthSessionProvider({ session, children }: { session: Session | null; children: ReactNode }) {
    return (
        <SessionProvider session={session} refetchOnWindowFocus={false}>
            {children}
        </SessionProvider>
    )
}
