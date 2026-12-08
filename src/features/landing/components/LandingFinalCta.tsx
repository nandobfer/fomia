import type { LandingContent } from "../schemas"
import type { LandingCtas } from "../utils/landing-cta"
import { LandingCtaButtons } from "./LandingCtaButtons"
import { LANDING_CONTAINER } from "./landing-layout"
import { Reveal } from "./Reveal"
import { LandingParticles } from "./particles/LandingParticles"

/** Convite final: faixa destacada com a rede de partículas (quando ligada) e os botões da sessão. */
export function LandingFinalCta({ ctas, content, network }: { ctas: LandingCtas; content: LandingContent["convite"]; network: boolean }) {
    return (
        <section aria-labelledby="landing-cta-titulo" className="py-16 lg:py-24">
            <div className={LANDING_CONTAINER}>
                <Reveal className="relative overflow-hidden rounded-2xl border border-primary/50 bg-card px-6 py-16 lg:px-10 lg:py-24">
                    <div aria-hidden className="pointer-events-none absolute inset-0 bg-[radial-gradient(70%_90%_at_50%_0%,color-mix(in_oklab,var(--primary)_18%,transparent),transparent_70%)]" />
                    {network && <LandingParticles id="landing-cta-particles" variant="constellation" />}
                    <div className="pointer-events-none relative z-10 mx-auto flex max-w-2xl flex-col items-center gap-6 text-center">
                        <h2 id="landing-cta-titulo" className="text-3xl font-bold tracking-tight text-balance text-foreground sm:text-4xl">
                            {content.titulo}
                        </h2>
                        <p className="text-lg text-pretty text-muted-foreground">{content.texto}</p>
                        <div className="pointer-events-auto">
                            <LandingCtaButtons ctas={ctas} className="justify-center" />
                        </div>
                    </div>
                </Reveal>
            </div>
        </section>
    )
}
