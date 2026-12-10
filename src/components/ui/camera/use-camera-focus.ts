"use client"

import { useCallback, useEffect, useRef } from "react"
import {
    FOCUS_HOLD_MS,
    FOCUS_RESTART_MS,
    applyTrackConstraints,
    cameraControls,
    continuousFocusConstraints,
    defaultFocusRegionConstraints,
    focusAtConstraints,
    focusRestartConstraints,
    type FramePoint,
} from "@/lib/camera"

/** Intervalo máximo entre as tentativas de voltar ao contínuo depois do `manual` (ms). */
export const FOCUS_RETRY_MAX_MS = 1000

/**
 * Aplica um modo de foco e confirma que ele valeu: o pedido vai em `advanced`, que o navegador pode ignorar resolvendo
 * a promessa mesmo assim. Quando o track informa `getSettings().focusMode`, só conta se for o modo pedido; sem ele,
 * vale a resposta.
 */
async function applyFocus(track: MediaStreamTrack, constraints: MediaTrackConstraints): Promise<boolean> {
    if (!(await applyTrackConstraints(track, constraints))) return false
    const wanted = (constraints.advanced?.[0] as { focusMode?: unknown } | undefined)?.focusMode
    if (typeof wanted !== "string") return true
    try {
        const actual = (track.getSettings?.() as { focusMode?: unknown } | undefined)?.focusMode
        return typeof actual !== "string" || actual === wanted
    } catch {
        return true
    }
}

/**
 * Foco ao tocar. Quando o track aceita `manual` com distância, cada toque reinicia a busca de foco: `manual` e, depois de
 * `FOCUS_RESTART_MS`, o contínuo de novo (com o ponto do sensor, quando houver foco por ponto). Sem `manual`, aplica
 * direto o contínuo com o ponto; sem ponto, reaplica o contínuo. Com ponto, depois de `FOCUS_HOLD_MS` volta à região
 * padrão (centro). Falhas são ignoradas (o anel aparece igual), menos a volta ao contínuo depois do `manual`, que é
 * repetida até ser aceita. Os temporizadores param a cada toque, ao trocar de track e ao desmontar; `settle` (início
 * da pinça) aplica na hora o contínuo pendente, para o foco não ficar travado no manual.
 */
export function useCameraFocus(track: MediaStreamTrack | null) {
    const restartTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
    const holdTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
    /** O contínuo que ainda vai voltar depois do `manual`. */
    const pending = useRef<(() => void) | null>(null)
    /**
     * Sequência do toque atual: resposta de um toque anterior (ou de outro track) não mexe na atual. `inflight` conta
     * os `applyConstraints` dela ainda sem resposta (a sequência continua ocupada enquanto espera o track).
     */
    const sequence = useRef<{ inflight: number } | null>(null)

    const cancel = () => {
        if (restartTimer.current) clearTimeout(restartTimer.current)
        if (holdTimer.current) clearTimeout(holdTimer.current)
        restartTimer.current = null
        holdTimer.current = null
        pending.current = null
        sequence.current = null
    }

    useEffect(() => cancel, [track])

    const focusAt = useCallback(
        (point: FramePoint | null) => {
            cancel()
            if (!track) return
            const token = { inflight: 0 }
            sequence.current = token
            const live = () => sequence.current === token
            /** Cada pedido ao track conta como ocupado até a resposta. */
            const tracked = <T,>(request: Promise<T>): Promise<T> => {
                token.inflight++
                return request.finally(() => {
                    token.inflight--
                })
            }
            const controls = cameraControls(track)
            const atPoint = point ? focusAtConstraints(point, controls) : null
            const cycle = continuousFocusConstraints(controls)
            const restart = focusRestartConstraints(controls)
            /**
             * Volta ao contínuo. Se a volta com o ponto falhar, tenta o contínuo sem ponto; depois do `manual`, se ainda
             * falhar, continua tentando (150 ms, 300 ms… até `FOCUS_RETRY_MAX_MS` entre tentativas) até ser aceito, o
             * track acabar ou outro toque recomeçar: a lente não pode ficar parada na distância manual.
             */
            const resumeNow = () => {
                if (restartTimer.current) clearTimeout(restartTimer.current)
                restartTimer.current = null
                pending.current = null
                const plain = async (attempt = 0): Promise<void> => {
                    if (!cycle || !live()) return
                    if ((await tracked(applyFocus(track, cycle))) || !live() || !restart || track.readyState === "ended") return
                    restartTimer.current = setTimeout(
                        () => {
                            restartTimer.current = null
                            void plain(attempt + 1)
                        },
                        Math.min(FOCUS_RESTART_MS * 2 ** attempt, FOCUS_RETRY_MAX_MS),
                    )
                }
                if (!atPoint) {
                    void plain()
                    return
                }
                const restore = defaultFocusRegionConstraints(controls)
                if (restore)
                    holdTimer.current = setTimeout(() => {
                        holdTimer.current = null
                        void tracked(applyTrackConstraints(track, restore))
                    }, FOCUS_HOLD_MS)
                void tracked(applyFocus(track, atPoint)).then((ok) => {
                    if (ok || !live()) return
                    if (holdTimer.current) clearTimeout(holdTimer.current)
                    holdTimer.current = null
                    void plain()
                })
            }
            if (!restart) {
                resumeNow()
                return
            }
            void tracked(applyTrackConstraints(track, restart))
            pending.current = resumeNow
            restartTimer.current = setTimeout(resumeNow, FOCUS_RESTART_MS)
        },
        [track],
    )

    const settle = useCallback(() => pending.current?.(), [])

    /**
     * Uma sequência de foco ainda está em curso: reinício pendente, volta ao contínuo sendo repetida, tempo no ponto
     * antes da volta ao centro ou algum pedido dela ao track ainda sem resposta (inclusive a própria volta ao centro e as
     * retentativas). Acaba quando tudo isso termina, ou quando a sequência é cancelada (outro foco, outro track).
     */
    const busy = useCallback(
        () => sequence.current !== null && (restartTimer.current !== null || holdTimer.current !== null || pending.current !== null || sequence.current.inflight > 0),
        [],
    )

    return { focusAt, settle, busy }
}
