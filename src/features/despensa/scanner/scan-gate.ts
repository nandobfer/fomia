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
    let locked: { code: string; since: number; lastSeen: number } | null = null
    return {
        observe(codes, now) {
            if (locked) {
                const seen = codes.includes(locked.code)
                if (seen) locked.lastSeen = now
                const released = now - locked.since >= options.cooldownMs || (!seen && now - locked.lastSeen >= options.absenceMs)
                if (released) locked = null
            }
            return codes.find((code) => code !== locked?.code) ?? null
        },
        lock(code, now) {
            locked = { code, since: now, lastSeen: now }
        },
    }
}
