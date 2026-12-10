"use client"

import { AnimatePresence, motion, useReducedMotion } from "framer-motion"
import { AUTO_HOLD_MS } from "@/lib/camera-vision/framing"
import { cn } from "@/lib/utils"

const RING_RADIUS = 38

/** Anel de contagem em volta do disparo: enche em `AUTO_HOLD_MS` e a foto sai sozinha. Com movimento reduzido, cheio. */
function CameraCountdown({ restartKey }: { restartKey: number }) {
    const reduceMotion = useReducedMotion()
    return (
        <svg aria-hidden viewBox="0 0 80 80" className="pointer-events-none absolute -inset-2 h-20 w-20 -rotate-90" data-testid="camera-countdown">
            <motion.circle
                key={restartKey}
                cx="40"
                cy="40"
                r={RING_RADIUS}
                fill="none"
                strokeWidth="4"
                strokeLinecap="round"
                className="stroke-primary"
                initial={reduceMotion ? false : { pathLength: 0 }}
                animate={{ pathLength: 1 }}
                transition={reduceMotion ? { duration: 0 } : { duration: AUTO_HOLD_MS / 1000, ease: "linear" }}
            />
        </svg>
    )
}

interface CameraShutterProps {
    active: boolean
    disabled: boolean
    /** Reconhecimento ativo e objeto à vista: o manual fica discreto (o automático faz a foto). */
    discreet: boolean
    /** Anel contando; `holdKey` recomeça o anel. */
    holding: boolean
    holdKey: number
    /** Modelo ainda carregando: aviso pequeno acima do disparo, sem bloquear nada. */
    preparing: boolean
    onShoot: () => void
}

/** Disparo manual (sempre disponível) com o anel do automático e o aviso de preparo do reconhecimento. */
export function CameraShutter({ active, disabled, discreet, holding, holdKey, preparing, onShoot }: CameraShutterProps) {
    return (
        <div className="relative flex flex-col items-center gap-3">
            <AnimatePresence>
                {preparing && (
                    <motion.p
                        key="preparando"
                        initial={{ opacity: 0 }}
                        animate={{ opacity: 1 }}
                        exit={{ opacity: 0 }}
                        className="pointer-events-none absolute bottom-full mb-3 whitespace-nowrap rounded-full bg-black/50 px-3 py-1 text-xs font-medium"
                        data-testid="camera-vision-preparing"
                    >
                        Preparando reconhecimento…
                    </motion.p>
                )}
            </AnimatePresence>
            <div className="relative h-16 w-16">
                {holding && <CameraCountdown restartKey={holdKey} />}
                <button
                    type="button"
                    aria-label="Tirar foto"
                    disabled={disabled}
                    onClick={onShoot}
                    data-discreet={discreet ? "true" : undefined}
                    className={cn(
                        "h-16 w-16 rounded-full border-4 border-white bg-white/30 shadow-md transition-[transform,opacity] active:scale-95 disabled:opacity-50 motion-reduce:transition-none motion-reduce:active:scale-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-black",
                        discreet && "scale-90 opacity-60",
                        // Fechando (fade de saída), os botões herdam o `pointer-events: none` do diálogo.
                        active && "pointer-events-auto",
                    )}
                />
            </div>
        </div>
    )
}
