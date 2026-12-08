import type { Metadata } from "next"
import Link from "next/link"
import { themeLogos } from "@/lib/theme/assets"
import { authPageHref } from "@/lib/auth/callback-url"
import { AuthFrame } from "@/features/auth/components/AuthFrame"
import { SignUpForm } from "@/features/auth/components/SignUpForm"
import { SIGNUP_UNAVAILABLE_MESSAGE, signupStatus } from "@/features/auth/server/accounts"
import { getThemeState } from "@/features/theme/server/state"

export const dynamic = "force-dynamic"
export const metadata: Metadata = { title: "Criar conta", robots: { index: false, follow: false } }

/** Autocadastro (público). A primeira conta vira administradora; depois, só com o cadastro aberto (Integrações › Perfix). */
export default async function SignUpPage({ searchParams }: { searchParams: Promise<{ callbackUrl?: string }> }) {
    const { callbackUrl } = await searchParams
    const [status, theme] = await Promise.all([signupStatus(), getThemeState()])
    return (
        <AuthFrame logos={themeLogos(theme.versions)} subtitle="Crie a sua conta">
            {status.open ? (
                <SignUpForm callbackUrl={callbackUrl ?? null} termsVersion={status.termsVersion} first={status.first} />
            ) : (
                <div className="space-y-4 text-center">
                    <p className="text-sm text-muted-foreground">{SIGNUP_UNAVAILABLE_MESSAGE}</p>
                    <Link href={authPageHref("/sign-in", callbackUrl)} className="text-sm text-primary underline-offset-2 hover:underline">
                        Voltar para a entrada
                    </Link>
                </div>
            )}
        </AuthFrame>
    )
}
