import { randomBytes } from "node:crypto"
import { hostname } from "node:os"

/**
 * Identidade deste processo. Uma prévia (container de teste que usa o MESMO banco da produção) roda com
 * `APP_PREVIEW=1`: o agendador interno não liga, para as rotinas não rodarem duas vezes.
 */

/** Processo único: host, pid e um sufixo aleatório (o pid se repete entre containers). */
export const INSTANCE_ID = `${hostname()}#${process.env.NODE_APP_INSTANCE ?? process.pid}#${randomBytes(3).toString("hex")}`

export const PREVIEW_SCHEDULER_MESSAGE = "Agendador desligado nesta prévia: as rotinas rodam só na produção."

/** Este processo é uma prévia (agendador automático desligado). */
export function isPreviewInstance(): boolean {
    return process.env.APP_PREVIEW === "1"
}

export function isProductionInstance(): boolean {
    return process.env.NODE_ENV === "production" && !isPreviewInstance() && process.env.NEXT_PHASE !== "phase-production-build"
}
