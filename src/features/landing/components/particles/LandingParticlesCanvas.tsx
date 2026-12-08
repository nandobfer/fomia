"use client"

import { useMemo, useState, type ComponentProps } from "react"
import Particles, { ParticlesProvider, type ParticlesPluginRegistrar } from "@tsparticles/react"
import { loadSlim } from "@tsparticles/slim"
import { useReducedMotion } from "framer-motion"
import { cn } from "@/lib/utils"
import { readThemeColor } from "@/features/theme/read-color"

type ParticlesOptions = NonNullable<ComponentProps<typeof Particles>["options"]>

const registerPlugins: ParticlesPluginRegistrar = async (engine) => {
    await loadSlim(engine)
}


function optionsFor(variant: "dust" | "constellation", color: string, reduced: boolean): ParticlesOptions {
    const base: ParticlesOptions = { fullScreen: { enable: false }, fpsLimit: 60, detectRetina: true, pauseOnBlur: true, pauseOnOutsideViewport: true }
    if (variant === "dust") {
        return {
            ...base,
            particles: {
                color: { value: color },
                move: { enable: !reduced, speed: 0.4, direction: "none", outModes: { default: "out" } },
                number: { density: { enable: true, width: 1400 }, value: 70 },
                opacity: { value: { min: 0.08, max: 0.35 } },
                size: { value: { min: 0.6, max: 2 } },
            },
        }
    }
    return {
        ...base,
        interactivity: { events: { onHover: { enable: !reduced, mode: "grab" } }, modes: { grab: { distance: 180, links: { opacity: 0.45 } } } },
        particles: {
            color: { value: color },
            links: { color, distance: 150, enable: true, opacity: 0.35, width: 1 },
            move: { enable: !reduced, speed: 1.2, direction: "none", outModes: { default: "out" } },
            number: { density: { enable: true, width: 1200 }, value: 60 },
            opacity: { value: { min: 0.2, max: 0.55 } },
            size: { value: { min: 1, max: 3 } },
        },
    }
}

/**
 * Partículas da página de apresentação (tsParticles, mesma exceção ao Framer Motion da tela de entrada), na cor
 * primária do tema. `dust`: poeira lenta (fundo da página inteira, fixo na janela com `layer="page"`);
 * `constellation`: rede de linhas que se liga ao cursor (início e convite final). Com movimento reduzido, parado.
 * Só no cliente: use `LandingParticles`, que carrega este componente sem SSR.
 */
export function LandingParticlesCanvas({ id, variant, layer = "section" }: { id: string; variant: "dust" | "constellation"; layer?: "page" | "section" }) {
    const reduced = useReducedMotion() === true
    const [color] = useState(() => readThemeColor("--primary"))
    const options = useMemo(() => (color ? optionsFor(variant, color, reduced) : {}), [color, variant, reduced])
    if (!color) return null
    return (
        <div aria-hidden className={cn("pointer-events-auto inset-0", layer === "page" ? "fixed -z-10" : "absolute z-0")}>
            <ParticlesProvider init={registerPlugins}>
                <Particles id={id} options={options} className="h-full w-full" />
            </ParticlesProvider>
        </div>
    )
}
