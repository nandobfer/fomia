"use client"

import { useEffect } from "react"
import { useReducedMotion } from "framer-motion"
import type { LandingSectionId } from "../constants"
import type { LandingContent } from "../schemas"
import { landingCtas, type LandingCtas } from "../utils/landing-cta"
import { landingNavItems, visibleLandingSections } from "../utils/landing-sections"
import { LandingFeatures } from "./LandingFeatures"
import { LandingFinalCta } from "./LandingFinalCta"
import { LandingFooter } from "./LandingFooter"
import { LandingHeader } from "./LandingHeader"
import { LandingHero } from "./LandingHero"
import { LandingSteps } from "./LandingSteps"
import { LandingParticles } from "./particles/LandingParticles"
import type { ThemeLogos } from "@/lib/theme/assets"

export interface LandingPageProps {
    /** Há sessão: mostra "Acessar o app". Decidido no servidor. */
    signedIn: boolean
    /** Cadastro aberto: "Começar agora" vai ao cadastro; senão, à entrada. */
    signupOpen: boolean
    /** Conteúdo vigente da integração "Landing Page" (ou o de fábrica), lido no servidor. */
    content: LandingContent
    /** Logo do Tema (arquivo enviado ou padrão de fábrica). */
    logos: ThemeLogos
}

function MiddleSection({ id, content, ctas }: { id: LandingSectionId; content: LandingContent; ctas: LandingCtas }) {
    if (id === "recursos") return <LandingFeatures content={content.recursos} />
    if (id === "como-funciona") return <LandingSteps content={content.passos} />
    return <LandingFinalCta ctas={ctas} content={content.convite} network={content.particulas.redeNoInicio} />
}

/**
 * Página de apresentação pública (`/`): topo, início, as seções do meio na ordem publicada na integração "Landing Page"
 * (recursos, como funciona e convite final, cada uma podendo ser escondida) e rodapé, sobre o fundo único de
 * partículas. Os botões dependem só da sessão, lida no servidor. Rolagem suave das âncoras só aqui e sem movimento
 * reduzido.
 */
export function LandingPage({ signedIn, signupOpen, content, logos }: LandingPageProps) {
    const reduced = useReducedMotion()
    useEffect(() => {
        if (reduced) return
        const root = document.documentElement
        const previous = root.style.scrollBehavior
        root.style.scrollBehavior = "smooth"
        return () => {
            root.style.scrollBehavior = previous
        }
    }, [reduced])

    const ctas = landingCtas({ signedIn, signupOpen, labels: content.botoes })
    return (
        <div className="relative isolate min-h-screen w-full overflow-x-hidden bg-background text-foreground" data-testid="landing-page">
            <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 -z-10 h-[80vh] bg-[radial-gradient(ellipse_at_top,color-mix(in_oklab,var(--primary)_22%,transparent),transparent_60%)]" />
            <LandingParticles id="landing-background-particles" variant="dust" layer="page" />
            <LandingHeader ctas={ctas} nav={landingNavItems(content)} logos={logos} />
            <main className="relative">
                <LandingHero ctas={ctas} content={content.inicio} network={content.particulas.redeNoInicio} />
                {visibleLandingSections(content.secoes).map((id) => (
                    <MiddleSection key={id} id={id} content={content} ctas={ctas} />
                ))}
            </main>
            <LandingFooter signedIn={signedIn} tagline={content.rodape.frase} signInLabel={content.botoes.entrar} logos={logos} />
        </div>
    )
}
