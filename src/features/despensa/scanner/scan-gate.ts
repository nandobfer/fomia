/**
 * Bloqueio de repetição do escaneador (módulo PURO). Depois de um produto ser resolvido (adicionado ou o painel
 * fechado), o MESMO código só dispara de novo quando sai do quadro (`absenceMs` sem ser visto) ou depois de
 * `cooldownMs`, o que vier primeiro. Um código diferente dispara na hora.
 */

export interface ScanGateOptions {
    cooldownMs: number
    absenceMs: number
}

export const SCAN_GATE_DEFAULTS: ScanGateOptions = { cooldownMs: 3000, absenceMs: 800 }

export interface ScanGate {
    /** Códigos vistos neste quadro (`now` em ms): devolve o código que deve disparar, ou `null`. */
    observe(codes: readonly string[], now: number): string | null
    /** O produto deste código foi resolvido agora: bloqueia a repetição a partir de `now`. */
    lock(code: string, now: number): void
}

export function createScanGate(options: ScanGateOptions = SCAN_GATE_DEFAULTS): ScanGate {
    const locked = new Map<string, { since: number; lastSeen: number }>()
    return {
        observe(codes, now) {
            for (const [code, lock] of locked) {
                const seen = codes.includes(code)
                if (seen) lock.lastSeen = now
                const released = now - lock.since >= options.cooldownMs || (!seen && now - lock.lastSeen >= options.absenceMs)
                if (released) locked.delete(code)
            }
            return codes.find((code) => !locked.has(code)) ?? null
        },
        lock(code, now) {
            locked.set(code, { since: now, lastSeen: now })
        },
    }
}
