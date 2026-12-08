import type { Metadata } from "next"
import { auth } from "@/auth"
import { APP_NAME } from "@/lib/app"
import { themeLogos } from "@/lib/theme/assets"
import { signupStatus } from "@/features/auth/server/accounts"
import { LandingPage } from "@/features/landing/components/LandingPage"
import { getPublicLandingContent } from "@/features/landing/server/content"
import { getThemeState } from "@/features/theme/server/state"

export const dynamic = "force-dynamic"

/** Título e descrição nos buscadores: os publicados na integração "Landing Page" (ou os de fábrica). */
export async function generateMetadata(): Promise<Metadata> {
    const { seo } = await getPublicLandingContent()
    return {
        title: { absolute: seo.titulo },
        description: seo.descricao,
        openGraph: { title: seo.titulo, description: seo.descricao, siteName: APP_NAME, locale: "pt_BR", type: "website" },
        robots: { index: true, follow: true },
    }
}

/**
 * Página pública de apresentação (`/`): conteúdo vigente da integração "Landing Page" (nunca falha: sem banco, o de
 * fábrica), a sessão e se o cadastro está aberto decidem os botões.
 */
export default async function HomePage() {
    const [content, session, signup, theme] = await Promise.all([getPublicLandingContent(), auth(), signupStatus().catch(() => ({ open: false })), getThemeState()])
    return <LandingPage signedIn={Boolean(session?.user?.id)} signupOpen={signup.open} content={content} logos={themeLogos(theme.versions)} />
}
