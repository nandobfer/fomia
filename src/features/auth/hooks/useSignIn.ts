"use client"

import { useState } from "react"
import { signIn } from "next-auth/react"
import type { SignInInput } from "../schemas"
import { credentialsResultMessage, safeCallbackUrl, SIGN_IN_GENERIC_MESSAGE } from "../sign-in-errors"
import { navigateTo } from "../navigate"

/**
 * Entrada por senha ou Google pelo cliente do Auth.js. Em caso de sucesso a tela
 * continua "carregando" até a navegação (recarga completa no destino relativo); em caso de erro a
 * mensagem fica em `error` e os campos são mantidos.
 */
export function useSignIn(callbackUrl: string | null, initialError: string | null = null) {
    const [error, setError] = useState<string | null>(initialError)
    const [pending, setPending] = useState<"credentials" | "google" | null>(null)
    const redirectTo = safeCallbackUrl(callbackUrl)

    /** `onSuccess` roda depois da entrada aceita e antes de navegar (ex.: "Lembrar meu acesso"). */
    const withCredentials = async (values: SignInInput, onSuccess?: () => void) => {
        setError(null)
        setPending("credentials")
        const result = await signIn("credentials", { email: values.email, senha: values.senha, redirect: false, redirectTo }).catch(() => null)
        const message = credentialsResultMessage(result)
        if (!message) {
            onSuccess?.()
            navigateTo(redirectTo)
            return true
        }
        setError(message)
        setPending(null)
        return false
    }

    const withGoogle = async () => {
        setError(null)
        setPending("google")
        // Redireciona para o Google; só volta aqui se algo falhar antes.
        await signIn("google", { redirectTo }).catch(() => {
            setError(SIGN_IN_GENERIC_MESSAGE)
            setPending(null)
        })
    }

    return { error, setError, pending, withCredentials, withGoogle }
}
