"use client"

import type { ReactNode } from "react"
import { motion, type Variants } from "framer-motion"

const item: Variants = {
    hidden: { opacity: 0, y: 24 },
    visible: (delay: number = 0) => ({ opacity: 1, y: 0, transition: { duration: 0.3, ease: "easeOut", delay } }),
}

const list: Variants = { visible: { transition: { staggerChildren: 0.08 } } }

/**
 * Aparece ao entrar na tela (uma vez). Com movimento reduzido, o `MotionConfig reducedMotion="user"` do layout raiz
 * tira o deslocamento e fica só o esmaecer. O mesmo elemento no servidor e no cliente (sem divergência de hidratação).
 */
export function Reveal({ children, className, delay = 0 }: { children: ReactNode; className?: string; delay?: number }) {
    return (
        <motion.div className={className} variants={item} initial="hidden" whileInView="visible" viewport={{ once: true, amount: 0.2 }} custom={delay}>
            {children}
        </motion.div>
    )
}

/** Lista com entrada escalonada dos itens (`RevealItem`). */
export function RevealList({ children, className, as = "ul", label }: { children: ReactNode; className?: string; as?: "ul" | "ol"; label?: string }) {
    const Tag = as === "ol" ? motion.ol : motion.ul
    return (
        <Tag className={className} aria-label={label} variants={list} initial="hidden" whileInView="visible" viewport={{ once: true, amount: 0.15 }}>
            {children}
        </Tag>
    )
}

export function RevealItem({ children, className }: { children: ReactNode; className?: string }) {
    return (
        <motion.li className={className} variants={item} whileHover={{ y: -4 }} transition={{ duration: 0.2 }}>
            {children}
        </motion.li>
    )
}
