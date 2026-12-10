"use client"

import { motion, useReducedMotion, type Transition } from "framer-motion"
import type { NormRect } from "@/lib/camera-vision/region"
import { cn } from "@/lib/utils"

const SPRING: Transition = { type: "spring", stiffness: 420, damping: 38, mass: 0.6 }
const INSTANT: Transition = { duration: 0 }
const DIM = "pointer-events-none absolute bg-black/40 backdrop-blur-sm"
const pct = (value: number) => `${Math.min(100, Math.max(0, value * 100))}%`

/**
 * Destaque do objeto reconhecido: o resto da prévia escurecido e desfocado (quatro faixas em volta do retângulo) e uma
 * borda com brilho sobre ele. O retângulo é normalizado na área visível, que é a própria prévia (cover e zoom digital
 * descontados): basta em percentual. Entre uma inferência e outra a borda anda por mola; com movimento reduzido, vai
 * direto e sem pulso. Não intercepta toques.
 */
export function CameraHighlight({ rect, className }: { rect: NormRect; className?: string }) {
    const reduceMotion = useReducedMotion()
    const transition = reduceMotion ? INSTANT : SPRING
    const { x, y, width, height } = rect
    const strips = [
        { key: "top", left: "0%", top: "0%", width: "100%", height: pct(y) },
        { key: "bottom", left: "0%", top: pct(y + height), width: "100%", height: pct(1 - y - height) },
        { key: "left", left: "0%", top: pct(y), width: pct(x), height: pct(height) },
        { key: "right", left: pct(x + width), top: pct(y), width: pct(1 - x - width), height: pct(height) },
    ]
    return (
        <div aria-hidden className={cn("pointer-events-none absolute inset-0", className)} data-testid="camera-highlight">
            {strips.map(({ key, ...box }) => (
                <motion.div key={key} className={DIM} initial={false} animate={box} transition={transition} data-testid={`camera-highlight-dim-${key}`} />
            ))}
            <motion.div
                className="pointer-events-none absolute rounded-xl border-2 border-primary shadow-[0_0_24px_4px] shadow-primary/60"
                initial={false}
                style={{ left: pct(x), top: pct(y), width: pct(width), height: pct(height) }}
                animate={{ left: pct(x), top: pct(y), width: pct(width), height: pct(height), ...(reduceMotion ? {} : { opacity: [1, 0.7, 1] }) }}
                transition={reduceMotion ? INSTANT : { ...SPRING, opacity: { duration: 1.4, repeat: Infinity, ease: "easeInOut" } }}
                data-testid="camera-highlight-frame"
                data-pulse={reduceMotion ? undefined : "true"}
            />
        </div>
    )
}
