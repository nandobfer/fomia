import { randomInt } from "node:crypto"
import { compare, hash } from "bcryptjs"

/** Custo do bcrypt. */
export const PASSWORD_HASH_COST = 12

/** Alfabeto da senha temporária: sem caracteres ambíguos (0/O, 1/l/I). */
const TEMPORARY_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789"
export const TEMPORARY_PASSWORD_LENGTH = 12

export function hashPassword(password: string): Promise<string> {
    return hash(password, PASSWORD_HASH_COST)
}

/**
 * Hash bcrypt descartável (custo 12, de uma senha que ninguém usa). Conferir contra ele quando o e-mail não
 * existe ou o perfil não tem senha iguala o tempo de resposta ao de um e-mail cadastrado: o login não
 * revela, pela latência, se um e-mail existe.
 */
export const TIMING_DUMMY_HASH = "$2b$12$ZJDlU6uhes5tqg5RyvbvBe4JhDCA.1luq7/Tka56D1OXJ.Hb344kG"

/** Gasta o mesmo tempo de uma conferência real e devolve sempre `false`. */
export async function rejectWithEqualTiming(password: string): Promise<false> {
    await compare(password || "-", TIMING_DUMMY_HASH)
    return false
}

export async function verifyPassword(password: string, passwordHash: string | null | undefined): Promise<boolean> {
    if (!password || !passwordHash) return false
    return compare(password, passwordHash)
}

/** Senha aleatória para o cadastro em lote (exibida uma única vez ao administrador). */
export function generateTemporaryPassword(length = TEMPORARY_PASSWORD_LENGTH): string {
    let value = ""
    for (let i = 0; i < length; i++) value += TEMPORARY_ALPHABET[randomInt(TEMPORARY_ALPHABET.length)]
    return value
}
