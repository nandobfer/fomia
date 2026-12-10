"use client"

import type { ReactNode, Ref } from "react"
import { AnimatePresence, motion, useIsPresent, useReducedMotion, type Variants } from "framer-motion"
import { cn } from "@/lib/utils"
import { fadeUp, textSwap } from "./presets"

interface SwapPaneProps {
    variants: Variants
    className?: string
    testId?: string
    children: ReactNode
    /** O `popLayout` mede e posiciona o conteúdo que sai por este `ref`. */
    ref?: Ref<HTMLDivElement>
}

/**
 * Conteúdo da troca. Enquanto sai, fica `inert` e sem toques: nada nele (botões, campos) age sobre dados antigos nem
 * recebe foco.
 */
function SwapPane({ variants, className, testId, children, ref }: SwapPaneProps) {
    const present = useIsPresent()
    return (
        <motion.div ref={ref} className={cn(className, !present && "pointer-events-none")} inert={!present} data-testid={testId} variants={variants} initial="hidden" animate="visible" exit="exit">
            {children}
        </motion.div>
    )
}

interface PresenceSwapProps {
    /** Muda quando o conteúdo é outro (estado, etapa): a troca anima; a mesma chave nunca desmonta. */
    swapKey: string
    /** `fadeUp` (estados) ou `tabSwap` (etapas). */
    variants?: Variants
    className?: string
    testId?: string
    children: ReactNode
}

/**
 * Troca de conteúdo por chave (`AnimatePresence mode="popLayout"`): o novo monta NA HORA, no lugar do anterior, e já
 * recebe toque e foco; o anterior sai por cima dele (fora do fluxo), `inert`. Nada anima na primeira montagem. Com
 * movimento reduzido, troca na hora: sem `animate`, `exit` nem `transition`.
 */
export function PresenceSwap({ swapKey, variants = fadeUp, className, testId, children }: PresenceSwapProps) {
    const reduceMotion = useReducedMotion()
    if (reduceMotion)
        return (
            <motion.div key={swapKey} className={className} data-testid={testId} initial={false}>
                {children}
            </motion.div>
        )
    return (
        <AnimatePresence mode="popLayout" initial={false}>
            <SwapPane key={swapKey} variants={variants} className={className} testId={testId}>
                {children}
            </SwapPane>
        </AnimatePresence>
    )
}

interface TextSwapProps {
    /** O texto (ou número) mostrado; quando muda, o novo entra de leve. */
    value: string | number
    className?: string
    children?: ReactNode
}

/**
 * Texto ou contador que troca de valor. Só o novo anima (sem saída, os dois nunca aparecem juntos) e o nó continua
 * dentro do mesmo pai: uma região `role="status"` em volta anuncia só o valor final. Com movimento reduzido, troca na hora.
 */
export function TextSwap({ value, className, children }: TextSwapProps) {
    const reduceMotion = useReducedMotion()
    const content = children ?? value
    if (reduceMotion)
        return (
            <motion.span className={className} initial={false}>
                {content}
            </motion.span>
        )
    return (
        <AnimatePresence mode="wait" initial={false}>
            <motion.span key={String(value)} className={className} variants={textSwap} initial="hidden" animate="visible">
                {content}
            </motion.span>
        </AnimatePresence>
    )
}
