"use client"

import { useEffect, useRef, useState, type ReactNode } from "react"
import { motion, useReducedMotion } from "framer-motion"
import { collapse } from "./presets"

interface AnimatedDetailsProps {
    summary: ReactNode
    className?: string
    summaryClassName?: string
    contentClassName?: string
    children: ReactNode
}

/**
 * `<details>` nativo (teclado, leitor de tela e busca da página continuam do navegador) cujo conteúdo abre e fecha a
 * altura (`collapse`). Abrir: o navegador abre na hora e o conteúdo cresce. Fechar (clique, Enter ou Espaço no
 * `<summary>`): o fechamento nativo é adiado — o conteúdo encolhe e só no fim da animação o `<details>` fecha; um novo
 * toque durante a saída cancela o fechamento. O conteúdo fica sempre montado (campos e valores não se perdem). Com
 * movimento reduzido, nada é interceptado: abre e fecha na hora. Enquanto encolhe, o conteúdo fica `inert` (fora da
 * ordem de foco e sem toques).
 *
 * O clique é tratado por um ouvinte nativo no próprio `<summary>` (fase do alvo), antes de o evento chegar ao
 * `<details>`: o cancelamento vale em qualquer DOM, sem depender da delegação de eventos do React na raiz.
 */
export function AnimatedDetails({ summary, className, summaryClassName, contentClassName, children }: AnimatedDetailsProps) {
    const reduceMotion = useReducedMotion()
    const detailsRef = useRef<HTMLDetailsElement>(null)
    const summaryRef = useRef<HTMLElement>(null)
    const [open, setOpen] = useState(false)
    const [closing, setClosing] = useState(false)
    const intercept = useRef(false)
    useEffect(() => {
        intercept.current = open && !reduceMotion
    }, [open, reduceMotion])
    useEffect(() => {
        const element = summaryRef.current
        if (!element) return
        const onClick = (event: MouseEvent) => {
            if (!intercept.current) return
            event.preventDefault()
            setClosing((current) => !current)
        }
        element.addEventListener("click", onClick)
        return () => element.removeEventListener("click", onClick)
    }, [])
    return (
        <details
            ref={detailsRef}
            className={className}
            onToggle={(event) => {
                setOpen(event.currentTarget.open)
                setClosing(false)
            }}
        >
            <summary ref={summaryRef} className={summaryClassName}>
                {summary}
            </summary>
            {reduceMotion ? (
                <motion.div className={contentClassName} initial={false}>
                    {children}
                </motion.div>
            ) : (
                // Fechando: o conteúdo sai da ordem de foco e da interação na hora (`inert`); Tab segue para depois da seção.
                <motion.div
                    className={contentClassName}
                    inert={closing}
                    data-closing={closing || undefined}
                    variants={collapse}
                    initial={false}
                    animate={open && !closing ? "visible" : "hidden"}
                    onAnimationComplete={(definition) => {
                        if (definition === "hidden" && closing && detailsRef.current) detailsRef.current.open = false
                    }}
                >
                    {children}
                </motion.div>
            )}
        </details>
    )
}
