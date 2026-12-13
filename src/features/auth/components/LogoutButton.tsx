"use client"

import { useState } from "react"
import { Loader2, LogOut } from "lucide-react"
import { signOut } from "next-auth/react"
import { clearRecipeDrafts } from "@/features/receitas/drafts"
import { SIGN_IN_PATH } from "@/lib/auth/paths"
import { withBasePath } from "@/lib/base-path"
import { cn } from "@/lib/utils"

/**
 * Sair: o Auth.js apaga o cookie e encerra todas as sessões da conta (`sessionVersion`); a volta para a entrada é uma
 * recarga completa, que limpa os caches do cliente. Os rascunhos das Receitas guardados no navegador são apagados.
 */
export function LogoutButton({ collapsed = false, className }: { collapsed?: boolean; className?: string }) {
    const [pending, setPending] = useState(false)

    async function handleLogout() {
        setPending(true)
        try {
            // A limpeza nunca impede o signOut (ela não lança, e fica dentro do try por garantia).
            clearRecipeDrafts()
            await signOut({ redirect: false })
        } finally {
            window.location.assign(withBasePath(SIGN_IN_PATH))
        }
    }

    return (
        <button
            type="button"
            onClick={handleLogout}
            disabled={pending}
            aria-label="Sair"
            title="Sair"
            className={cn(
                "flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-xs text-sidebar-foreground/80 transition-colors hover:bg-sidebar-accent hover:text-sidebar-accent-foreground disabled:opacity-60",
                collapsed && "justify-center px-0",
                className,
            )}
        >
            {pending ? <Loader2 className="h-4 w-4 animate-spin" /> : <LogOut className="h-4 w-4" />}
            {!collapsed && <span>Sair</span>}
        </button>
    )
}
