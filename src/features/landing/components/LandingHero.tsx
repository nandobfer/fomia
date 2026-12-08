"use client"

import { motion } from "framer-motion"
import { Check } from "lucide-react"
import { cn } from "@/lib/utils"
import type { LandingContent } from "../schemas"
import type { LandingCtas } from "../utils/landing-cta"
import { LandingCtaButtons } from "./LandingCtaButtons"
import { LANDING_CONTAINER } from "./landing-layout"
import { LandingParticles } from "./particles/LandingParticles"

const enter = (delay: number) => ({ initial: { opacity: 0, y: 18 }, animate: { opacity: 1, y: 0 }, transition: { duration: 0.5, delay, ease: [0.22, 1, 0.36, 1] as const } })

/**
 * Início: benefício em destaque e os botões da sessão, sobre a rede de partículas (quando ligada na integração
 * "Landing Page"; desligada, fica só o fundo de partículas da página).
 */
export function LandingHero({ ctas, content, network }: { ctas: LandingCtas; content: LandingContent["inicio"]; network: boolean }) {
    return (
        <section aria-labelledby="landing-hero-titulo" className="relative flex min-h-svh items-center overflow-hidden pb-16 pt-28">
            {network && <LandingParticles id="landing-hero-particles" variant="constellation" />}
            <div className={cn(LANDING_CONTAINER, "pointer-events-none relative z-10 flex flex-col items-center text-center")}>
                <div className="pointer-events-auto flex max-w-3xl flex-col items-center gap-6">
                    <motion.p {...enter(0)} className="text-xs font-semibold uppercase tracking-widest text-primary">
                        {content.chamada}
                    </motion.p>
                    <motion.h1 {...enter(0.05)} id="landing-hero-titulo" className="text-4xl font-bold tracking-tight text-balance text-foreground sm:text-5xl lg:text-6xl">
                        {content.titulo} <span className="text-primary">{content.destaque}</span>
                    </motion.h1>
                    <motion.p {...enter(0.1)} className="max-w-xl text-lg text-pretty text-muted-foreground sm:text-xl">
                        {content.subtitulo}
                    </motion.p>
                    <motion.div {...enter(0.15)}>
                        <LandingCtaButtons ctas={ctas} className="justify-center" />
                    </motion.div>
                    {content.destaques.length > 0 && (
                        <motion.ul {...enter(0.2)} className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:justify-center sm:gap-6" aria-label="Destaques">
                            {content.destaques.map((item) => (
                                <li key={item.id} className="flex items-center gap-2 text-sm text-muted-foreground">
                                    <Check aria-hidden className="h-4 w-4 shrink-0 text-primary" />
                                    {item.texto}
                                </li>
                            ))}
                        </motion.ul>
                    )}
                </div>
            </div>
        </section>
    )
}
