import type { Transition, Variants } from "framer-motion"

/** Durações e presets de animação do app (≈150–300 ms, sem bloquear a interação). */
export const DURATION = { fast: 0.15, base: 0.2, slow: 0.3 } as const

export const easeOut: Transition = { duration: DURATION.base, ease: "easeOut" }

export const fadeUp: Variants = {
    hidden: { opacity: 0, y: 8 },
    visible: { opacity: 1, y: 0, transition: easeOut },
    exit: { opacity: 0, y: -6, transition: { duration: DURATION.fast } },
}

export const listContainer: Variants = {
    visible: { transition: { staggerChildren: 0.04 } },
}

export const listItem: Variants = {
    hidden: { opacity: 0, y: 6 },
    visible: { opacity: 1, y: 0, transition: easeOut },
    exit: { opacity: 0, x: -8, transition: { duration: DURATION.fast } },
}

/** Troca de abas/etapas (`AnimatePresence mode="wait"`). */
export const tabSwap: Variants = {
    hidden: { opacity: 0, x: 12 },
    visible: { opacity: 1, x: 0, transition: easeOut },
    exit: { opacity: 0, x: -12, transition: { duration: DURATION.fast } },
}

/** Reversão animada de resposta otimista que falhou. */
export const shakeOnError: { x: number[]; transition: Transition } = { x: [0, -6, 6, -4, 4, 0], transition: { duration: DURATION.slow } }

/**
 * Bloco que aparece/some empurrando o que vem depois (avisos, erros, linhas): altura e opacidade. O corte
 * (`overflow: hidden`) só vale durante a animação: no fim, o anel de foco dos botões de dentro não fica cortado.
 */
export const collapse: Variants = {
    hidden: { opacity: 0, height: 0, overflow: "hidden" },
    visible: { opacity: 1, height: "auto", overflow: "hidden", transition: easeOut, transitionEnd: { overflow: "visible" } },
    exit: { opacity: 0, height: 0, overflow: "hidden", transition: { duration: DURATION.fast } },
}

/** Texto/contador que trocou de valor: o novo entra de leve (sem saída, para não empilhar os dois). */
export const textSwap: Variants = {
    hidden: { opacity: 0, y: -4 },
    visible: { opacity: 1, y: 0, transition: { duration: DURATION.fast, ease: "easeOut" } },
}

/** Selo, chip ou marcador que entra/sai no lugar (sem empurrar o layout). */
export const popIn: Variants = {
    hidden: { opacity: 0, scale: 0.9 },
    visible: { opacity: 1, scale: 1, transition: { duration: DURATION.fast, ease: "easeOut" } },
    exit: { opacity: 0, scale: 0.9, transition: { duration: DURATION.fast } },
}

/** Pulso de confirmação (ex.: o campo do − / +). */
export const pulse: { scale: number[]; transition: Transition } = { scale: [1, 1.04, 1], transition: { duration: DURATION.base, ease: "easeOut" } }

/**
 * Retorno de toque em CSS (o `scale` do Tailwind 4 não disputa o `transform` do Framer). Só com `motion-safe`: com
 * movimento reduzido, nada escala; as cores continuam com transição.
 */
export const PRESS_FEEDBACK_CLASS = "motion-safe:transition-[color,background-color,border-color,scale] motion-safe:active:scale-[0.97]"
