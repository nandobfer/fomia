"use client"

import Link from "next/link"
import { useState } from "react"
import { Controller, useForm } from "react-hook-form"
import { zodResolver } from "@hookform/resolvers/zod"
import { AnimatePresence, motion } from "framer-motion"
import { Loader2 } from "lucide-react"
import { signIn } from "next-auth/react"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Field } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { api, apiErrorMessage } from "@/lib/api"
import { authPageHref, safeCallbackUrl } from "@/lib/auth/callback-url"
import { signUpSchema, type SignUpInput } from "../schemas"
import { navigateTo } from "../navigate"
import { PasswordInput } from "./PasswordInput"

interface SignUpFormProps {
    callbackUrl: string | null
    /** Versão vigente dos termos (`null` = não publicados: só a primeira conta se cadastra). */
    termsVersion: number | null
    /** A primeira conta do app (vira administradora). */
    first: boolean
}

/** Autocadastro por e-mail e senha; criada a conta, entra com ela e vai para o destino. */
export function SignUpForm({ callbackUrl, termsVersion, first }: SignUpFormProps) {
    const [error, setError] = useState<string | null>(null)
    const [pending, setPending] = useState(false)
    const form = useForm<SignUpInput>({
        resolver: zodResolver(signUpSchema),
        defaultValues: { nome: "", email: "", senha: "", confirmarSenha: "", aceiteTermos: false, versaoTermos: termsVersion },
        mode: "onTouched",
    })
    const errors = form.formState.errors

    const onSubmit = form.handleSubmit(async (values) => {
        setError(null)
        setPending(true)
        try {
            await api.post("/auth/sign-up", values)
            const result = await signIn("credentials", { email: values.email, senha: values.senha, redirect: false })
            if (result?.error) throw new Error("Conta criada, mas não foi possível entrar. Entre com o e-mail e a senha.")
            navigateTo(safeCallbackUrl(callbackUrl))
        } catch (failure) {
            setError(apiErrorMessage(failure, failure instanceof Error ? failure.message : "Não foi possível criar a conta."))
            setPending(false)
        }
    })

    return (
        <form onSubmit={onSubmit} className="space-y-4" noValidate>
            {first && <p className="rounded-md border border-primary/40 bg-primary/10 px-3 py-2 text-sm">Primeiro acesso: esta conta será a administradora do app.</p>}
            <AnimatePresence initial={false}>
                {error && (
                    <motion.p key="error" initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: "auto" }} exit={{ opacity: 0, height: 0 }} role="alert" className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive">
                        {error}
                    </motion.p>
                )}
            </AnimatePresence>
            <Field id="sign-up-nome" label="Nome" error={errors.nome?.message}>
                <Input id="sign-up-nome" autoComplete="name" autoFocus disabled={pending} {...form.register("nome")} />
            </Field>
            <Field id="sign-up-email" label="E-mail" error={errors.email?.message}>
                <Input id="sign-up-email" type="email" autoComplete="email" disabled={pending} {...form.register("email")} />
            </Field>
            <Field id="sign-up-senha" label="Senha" error={errors.senha?.message}>
                <PasswordInput id="sign-up-senha" autoComplete="new-password" disabled={pending} {...form.register("senha")} />
            </Field>
            <Field id="sign-up-confirmar" label="Confirmar senha" error={errors.confirmarSenha?.message}>
                <PasswordInput id="sign-up-confirmar" autoComplete="new-password" disabled={pending} {...form.register("confirmarSenha")} />
            </Field>
            {termsVersion !== null && (
                <div className="space-y-1">
                    <div className="flex items-start gap-2">
                        <Controller
                            control={form.control}
                            name="aceiteTermos"
                            render={({ field }) => <Checkbox id="sign-up-termos" checked={field.value} disabled={pending} onCheckedChange={(checked) => field.onChange(checked === true)} />}
                        />
                        <Label htmlFor="sign-up-termos" className="text-sm font-normal">
                            Li e aceito os{" "}
                            <Link href="/termos" target="_blank" className="text-primary underline-offset-2 hover:underline">
                                termos de uso
                            </Link>{" "}
                            e a{" "}
                            <Link href="/privacidade" target="_blank" className="text-primary underline-offset-2 hover:underline">
                                política de privacidade
                            </Link>
                            .
                        </Label>
                    </div>
                    {errors.aceiteTermos?.message && (
                        <p role="alert" className="text-xs text-destructive">
                            {errors.aceiteTermos.message}
                        </p>
                    )}
                </div>
            )}
            <Button type="submit" className="w-full" disabled={pending}>
                {pending ? (
                    <>
                        <Loader2 className="h-4 w-4 animate-spin" /> Criando a conta…
                    </>
                ) : (
                    "Criar conta"
                )}
            </Button>
            <p className="text-center text-sm text-muted-foreground">
                Já tem conta?{" "}
                <Link href={authPageHref("/sign-in", callbackUrl)} className="text-primary underline-offset-2 hover:underline">
                    Entrar
                </Link>
            </p>
        </form>
    )
}
