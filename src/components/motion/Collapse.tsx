"use client"

import type { ReactNode } from "react"
import { AnimatePresence, motion, useIsPresent, useReducedMotion } from "framer-motion"
import { collapse } from "./presets"

interface CollapseItemProps {
    children: ReactNode
    className?: string
    /** `span` dentro de conteúdo de frase (ex.: dentro de um `<button>`), já com `display: block`. */
    as?: "div" | "span"
    testId?: string
}

/**
 * Item que entra e sai abrindo/fechando a altura. Filho direto de um `AnimatePresence` (com `key`). Com movimento
 * reduzido, aparece e some na hora: sem `animate`, `exit` nem `transition` (a altura empurraria o resto da tela).
 * Saindo, fica `inert` e sem toques: o que ainda aparece na animação não age nem recebe foco.
 */
export function CollapseItem({ children, className, as = "div", testId }: CollapseItemProps) {
    const reduceMotion = useReducedMotion()
    const present = useIsPresent()
    const Tag = as === "span" ? motion.span : motion.div
    const tagClass = as === "span" ? ["block", className].filter(Boolean).join(" ") : className
    if (reduceMotion)
        return (
            <Tag className={tagClass} data-testid={testId} initial={false}>
                {children}
            </Tag>
        )
    return (
        <Tag className={[tagClass, present ? null : "pointer-events-none"].filter(Boolean).join(" ") || undefined} inert={!present} data-testid={testId} variants={collapse} initial="hidden" animate="visible" exit="exit">
            {children}
        </Tag>
    )
}

interface CollapseProps extends CollapseItemProps {
    show: boolean
}

/** Bloco condicional (aviso, erro, dica) que aparece e some com animação de altura; nada anima na primeira montagem. */
export function Collapse({ show, children, className, as, testId }: CollapseProps) {
    return (
        <AnimatePresence initial={false}>
            {show && (
                <CollapseItem key="collapse" className={className} as={as} testId={testId}>
                    {children}
                </CollapseItem>
            )}
        </AnimatePresence>
    )
}
