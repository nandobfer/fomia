"use client"

import Link from "next/link"
import { useForm } from "react-hook-form"
import { zodResolver } from "@hookform/resolvers/zod"
import { AnimatePresence, motion } from "framer-motion"
import { Loader2 } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Field } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { authPageHref } from "@/lib/auth/callback-url"
import { signInSchema, type SignInInput } from "../schemas"
import { useSignIn } from "../hooks/useSignIn"
import { GoogleSignInButton } from "./GoogleSignInButton"
import { PasswordInput } from "./PasswordInput"

interface SignInFormProps {
    callbackUrl: string | null
    initialError: string | null
    methods: { emailPassword: boolean; google: boolean }
    signupOpen: boolean
}

/** Entrar com e-mail e senha e/ou Google (os métodos ligados na integração Autenticação). */
export function SignInForm({ callbackUrl, initialError, methods, signupOpen }: SignInFormProps) {
    const { error, pending, withCredentials, withGoogle } = useSignIn(callbackUrl, initialError)
    const form = useForm<SignInInput>({ resolver: zodResolver(signInSchema), defaultValues: { email: "", senha: "" }, mode: "onTouched" })
    const emailError = form.formState.errors.email?.message
    const senhaError = form.formState.errors.senha?.message
    const busy = pending !== null

    const onSubmit = form.handleSubmit(async (values) => {
        await withCredentials(values)
    })

    return (
        <div className="space-y-4">
            <AnimatePresence initial={false}>
                {error && (
                    <motion.p key="error" initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: "auto" }} exit={{ opacity: 0, height: 0 }} role="alert" className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive">
                        {error}
                    </motion.p>
                )}
            </AnimatePresence>
            {methods.emailPassword && (
                <form onSubmit={onSubmit} className="space-y-4" noValidate>
                    <Field id="sign-in-email" label="E-mail" error={emailError}>
                        <Input id="sign-in-email" type="email" autoComplete="email" autoFocus disabled={busy} aria-invalid={emailError ? true : undefined} {...form.register("email")} />
                    </Field>
                    <Field id="sign-in-senha" label="Senha" error={senhaError}>
                        <PasswordInput id="sign-in-senha" autoComplete="current-password" disabled={busy} aria-invalid={senhaError ? true : undefined} {...form.register("senha")} />
                    </Field>
                    <Button type="submit" className="w-full" disabled={busy}>
                        {pending === "credentials" ? (
                            <>
                                <Loader2 className="h-4 w-4 animate-spin" /> Entrando…
                            </>
                        ) : (
                            "Entrar"
                        )}
                    </Button>
                </form>
            )}
            {methods.google && <GoogleSignInButton pending={pending === "google"} disabled={busy} onClick={() => void withGoogle()} />}
            {signupOpen && (
                <p className="text-center text-sm text-muted-foreground">
                    Não tem conta?{" "}
                    <Link href={authPageHref("/sign-up", callbackUrl)} className="text-primary underline-offset-2 hover:underline">
                        Criar conta
                    </Link>
                </p>
            )}
        </div>
    )
}
