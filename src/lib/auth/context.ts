import { cache } from "react"
import { Types } from "mongoose"
import { expandPermissions, hasPermission, isWildcard, toRoleLike, type EffectivePermissions, type RoleLike } from "@nandobfer/perfix"
import { DomainError } from "@/lib/api/route"
import { dbConnect } from "@/lib/db"
import { Role, type IRole } from "@/lib/db/models/Role"
import { User, type IUser } from "@/lib/db/models/User"
import type { PermissionKey } from "@/lib/permissions/catalog"

/**
 * Contexto de acesso da requisição (SOMENTE servidor): a conta da sessão do Auth.js, os perfis ativos e as permissões
 * efetivas do Perfix (união dos perfis; `*` = tudo). A autoridade é sempre esta guarda: a tela só esconde.
 */

export interface AuthUser {
    id: string
    nome: string
    email: string
    aceiteTermosVersao: number | null
}

export interface AuthContext {
    userId: string
    user: AuthUser
    roles: RoleLike[]
    effective: EffectivePermissions
}

export const UNAUTHENTICATED_MESSAGE = "Entre para continuar."
export const FORBIDDEN_MESSAGE = "Você não tem permissão para esta ação."

/** Monta o contexto de uma conta ativa (`null` para conta inexistente ou desativada). */
export async function loadAuthContext(userId: string): Promise<AuthContext | null> {
    if (!Types.ObjectId.isValid(userId)) return null
    await dbConnect()
    const user = await User.findById(userId).lean<IUser>()
    if (!user || user.ativo === false) return null
    const rows = user.roleIds.length ? await Role.find({ _id: { $in: user.roleIds }, ativo: true }).lean<IRole[]>() : []
    const roles = rows.map((row) => toRoleLike({ ...row, cor: row.cor ?? undefined }))
    return {
        userId: String(user._id),
        user: { id: String(user._id), nome: user.nome, email: user.email, aceiteTermosVersao: user.aceiteTermos?.versao ?? null },
        roles,
        effective: expandPermissions(roles),
    }
}

/** Contexto da sessão atual (uma leitura por requisição); `null` sem sessão válida. */
export const getAuthContext = cache(async (): Promise<AuthContext | null> => {
    const { auth } = await import("@/auth")
    const session = await auth()
    const userId = session?.user?.id
    return userId ? loadAuthContext(userId) : null
})

/** @throws {DomainError} 401 sem sessão válida. */
export async function requireAuth(): Promise<AuthContext> {
    const context = await getAuthContext()
    if (!context) throw new DomainError(401, UNAUTHENTICATED_MESSAGE, "UNAUTHENTICATED")
    return context
}

export const can = (context: Pick<AuthContext, "effective"> | null, key: PermissionKey) => Boolean(context && hasPermission(context.effective, key))
export const isAdministrator = (context: Pick<AuthContext, "effective"> | null) => Boolean(context && isWildcard(context.effective))

/** @throws {DomainError} 403 sem a permissão. */
export function assertPermission(context: AuthContext, key: PermissionKey): void {
    if (!can(context, key)) throw new DomainError(403, FORBIDDEN_MESSAGE, "FORBIDDEN", { required: key })
}

/** Sessão válida com a permissão (401/403 em `DomainError`). */
export async function requirePermission(key: PermissionKey): Promise<AuthContext> {
    const context = await requireAuth()
    assertPermission(context, key)
    return context
}

/** Permissões do contexto em lista (DTO para o navegador). */
export const permissionList = (context: Pick<AuthContext, "effective">) => [...context.effective].sort()
