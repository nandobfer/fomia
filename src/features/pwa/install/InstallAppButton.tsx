"use client"

import type { ReactNode } from "react"
import { AnimatePresence, motion, useReducedMotion } from "framer-motion"
import { Download } from "lucide-react"
import { usePwaInstall } from "./usePwaInstall"

export const INSTALL_APP_LABEL = "Instalar app"

/**
 * "Instalar app" (FOM-9): só aparece quando este navegador pode instalar e o app ainda não está aberto como app. Sem
 * banner: a pessoa escolhe quando. `render` desenha o controle no estilo de quem usa (menu, landing).
 */
export function InstallAppButton({ render, onSelect, className }: { render: (props: { onClick: () => void; label: string; icon: ReactNode }) => ReactNode; onSelect?: () => void; className?: string }) {
    const { available, install } = usePwaInstall()
    const reduceMotion = useReducedMotion()
    const onClick = () => {
        install()
        onSelect?.()
    }
    return (
        <AnimatePresence initial={false}>
            {available && (
                <motion.div
                    key="install"
                    initial={reduceMotion ? false : { opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={reduceMotion ? undefined : { opacity: 0 }}
                    transition={{ duration: 0.2 }}
                    className={className}
                    data-testid="install-app"
                >
                    {render({ onClick, label: INSTALL_APP_LABEL, icon: <Download className="h-4 w-4" aria-hidden /> })}
                </motion.div>
            )}
        </AnimatePresence>
    )
}
