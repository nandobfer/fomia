"use client"

import { useState, type ReactNode } from "react"
import { motion } from "framer-motion"
import { fadeUp } from "./presets"

interface AnimatedDetailsProps {
    summary: ReactNode
    className?: string
    summaryClassName?: string
    contentClassName?: string
    children: ReactNode
}

/**
 * `<details>` nativo (teclado, leitor de tela e busca da página continuam do navegador) cujo conteúdo entra com
 * `fadeUp` ao abrir. O conteúdo fica sempre montado (campos e valores não se perdem). Fechar é instantâneo: o `<details>`
 * esconde o conteúdo na hora. Com movimento reduzido, o `MotionConfig` tira o deslocamento e sobra o fade.
 */
export function AnimatedDetails({ summary, className, summaryClassName, contentClassName, children }: AnimatedDetailsProps) {
    const [open, setOpen] = useState(false)
    return (
        <details className={className} onToggle={(event) => setOpen(event.currentTarget.open)}>
            <summary className={summaryClassName}>{summary}</summary>
            <motion.div className={contentClassName} variants={fadeUp} initial={false} animate={open ? "visible" : "hidden"}>
                {children}
            </motion.div>
        </details>
    )
}
