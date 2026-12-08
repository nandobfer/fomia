"use client"

import type { ComponentProps } from "react"
import dynamic from "next/dynamic"
import { useThemeMode } from "@nandobfer/integracoes/tema/react"
import type { LandingParticlesCanvas as Canvas } from "./LandingParticlesCanvas"

/** Partículas só no cliente (lêem os tokens do tema do DOM): evita divergência de hidratação. */
const LandingParticlesCanvas = dynamic(() => import("./LandingParticlesCanvas").then((mod) => mod.LandingParticlesCanvas), { ssr: false })

/** Recria o canvas ao trocar Claro/Escuro: a cor da primária muda de um modo para o outro. */
export function LandingParticles(props: ComponentProps<typeof Canvas>) {
    const { mode } = useThemeMode()
    return <LandingParticlesCanvas key={mode} {...props} />
}
