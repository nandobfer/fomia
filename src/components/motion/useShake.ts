"use client"

import { useCallback } from "react"
import { useAnimate, useReducedMotion } from "framer-motion"
import { pulse, shakeOnError } from "./presets"

/**
 * Tremida de erro (`shakeOnError`) sob demanda: `ref` no elemento e `shake()` quando a ação falha. Com movimento
 * reduzido, não faz nada (o aviso de erro continua no toast/texto).
 */
export function useShake<T extends HTMLElement = HTMLDivElement>() {
    const [scope, animate] = useAnimate<T>()
    const reduceMotion = useReducedMotion()
    const shake = useCallback(() => {
        if (reduceMotion || !scope.current) return
        void animate(scope.current, { x: shakeOnError.x }, shakeOnError.transition)
    }, [animate, reduceMotion, scope])
    return [scope, shake] as const
}

/** Pulso de confirmação (`pulse`) sob demanda; com movimento reduzido, não faz nada. */
export function usePulse<T extends HTMLElement = HTMLDivElement>() {
    const [scope, animate] = useAnimate<T>()
    const reduceMotion = useReducedMotion()
    const trigger = useCallback(() => {
        if (reduceMotion || !scope.current) return
        void animate(scope.current, { scale: pulse.scale }, pulse.transition)
    }, [animate, reduceMotion, scope])
    return [scope, trigger] as const
}
