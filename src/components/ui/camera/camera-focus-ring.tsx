"use client"

import { motion } from "framer-motion"

/** Lado do anel de foco (px). */
const SIZE = 72

/**
 * Anel de foco no ponto tocado, como nas câmeras dos celulares: entra encolhendo (≈200 ms), fica e some em fade. Com
 * movimento reduzido, o `MotionConfig` anula a escala e fica só a opacidade. Não intercepta toques; quem desenha troca a
 * `key` a cada toque para a animação recomeçar.
 */
export function CameraFocusRing({ x, y }: { x: number; y: number }) {
    return (
        <motion.span
            aria-hidden
            data-testid="camera-focus-ring"
            className="pointer-events-none absolute rounded-xl border-2 border-white shadow-[0_0_6px] shadow-black/50"
            style={{ left: x - SIZE / 2, top: y - SIZE / 2, width: SIZE, height: SIZE }}
            initial={{ opacity: 0, scale: 1.4 }}
            animate={{ opacity: [0, 1, 1, 0], scale: [1.4, 1, 1, 1] }}
            transition={{ duration: 1, times: [0, 0.2, 0.8, 1], ease: "easeOut" }}
        />
    )
}
