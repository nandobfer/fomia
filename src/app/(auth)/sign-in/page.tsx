import type { Metadata } from "next"
import { themeLogos } from "@/lib/theme/assets"
import { AuthFrame } from "@/features/auth/components/AuthFrame"
import { SignInForm } from "@/features/auth/components/SignInForm"
import { signupStatus } from "@/features/auth/server/accounts"
import { getSignInMethods } from "@/features/auth/server/settings"
import { signInErrorMessage } from "@/features/auth/sign-in-errors"
import { getThemeState } from "@/features/theme/server/state"

export const dynamic = "force-dynamic"
export const metadata: Metadata = { title: "Entrar", robots: { index: false, follow: false } }

/** Tela de entrada (pública): os métodos ligados na integração Autenticação e o link de cadastro quando aberto. */
export default async function SignInPage({ searchParams }: { searchParams: Promise<{ callbackUrl?: string; error?: string }> }) {
    const { callbackUrl, error } = await searchParams
    const [methods, signup, theme] = await Promise.all([getSignInMethods(), signupStatus(), getThemeState()])
    return (
        <AuthFrame logos={themeLogos(theme.versions)} subtitle="Entre para continuar">
            <SignInForm callbackUrl={callbackUrl ?? null} initialError={signInErrorMessage(error)} methods={methods} signupOpen={signup.open} />
        </AuthFrame>
    )
}
