"use client"

import { AnimatePresence, motion } from "framer-motion"
import { popIn } from "@/components/motion/presets"

const FORMAT = new Intl.NumberFormat("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 })

/** Fator de zoom ("2,0×"). */
export const formatZoom = (factor: number) => `${FORMAT.format(factor)}×`

/** Fator de zoom discreto acima do disparo, só durante o gesto (e logo depois). */
export function CameraZoomBadge({ factor, visible }: { factor: number; visible: boolean }) {
    return (
        <div className="pointer-events-none absolute inset-x-0 bottom-[calc(max(1.5rem,env(safe-area-inset-bottom))+5rem)] flex justify-center">
            <AnimatePresence>
                {visible && (
                    <motion.span
                        role="status"
                        data-testid="camera-zoom-badge"
                        variants={popIn}
                        initial="hidden"
                        animate="visible"
                        exit="exit"
                        className="rounded-full bg-black/50 px-3 py-1 text-sm font-medium tabular-nums text-white"
                    >
                        {formatZoom(factor)}
                    </motion.span>
                )}
            </AnimatePresence>
        </div>
    )
}
