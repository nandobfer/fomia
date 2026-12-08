import { z } from "zod"

/**
 * Escopos dos tokens de sistema da API interna (módulo PURO: tela e servidor).
 *
 * - `api:v1:*` — todas as rotas da API v1 que exigem escopo (atuais e futuras);
 * - `api:v1:<recurso>` — uma rota (declarada em `PUBLIC_TOKEN_ROUTES`).
 *
 * Token sem escopo gravado é legado: acessa só as rotas livres (`whoami`).
 */

export const API_SCOPE_ALL = "api:v1:*"
const API_PREFIX = "api:v1:"

export const apiRouteScope = (resource: string) => `${API_PREFIX}${resource}`

const SCOPE_PATTERN = /^api:v1:(\*|[a-z0-9][a-z0-9_.-]*)$/

export const apiTokenScopeSchema = z.string().regex(SCOPE_PATTERN, "Escopo inválido")

/** Escopos concedidos a um token: pelo menos um, sem repetição. */
export const apiTokenScopesSchema = z
    .array(apiTokenScopeSchema)
    .min(1, "Escolha pelo menos um escopo")
    .max(500, "Escopos demais")
    .superRefine((scopes, ctx) => {
        if (new Set(scopes).size !== scopes.length) ctx.addIssue({ code: "custom", message: "Escopo repetido" })
    })

export const isApiScope = (scope: string) => scope.startsWith(API_PREFIX)

/** Escopos efetivos de um token gravado (`undefined`/`null` = legado, sem escopo). */
export function effectiveScopes(saved: readonly string[] | null | undefined): { scopes: string[]; legacy: boolean } {
    return Array.isArray(saved) && saved.length > 0 ? { scopes: [...saved], legacy: false } : { scopes: [], legacy: true }
}

/** A rota está liberada? `null` = livre para qualquer token válido. */
export function routeAllowed(scopes: readonly string[], required: string | null): boolean {
    if (required === null) return true
    return scopes.includes(required) || (required.startsWith(API_PREFIX) && scopes.includes(API_SCOPE_ALL))
}

// ---------------------------------------------------------------- seleção da tela

export interface ApiTokenScopeSelection {
    apiAll: boolean
    apiRoutes: string[]
}

export const EMPTY_SCOPE_SELECTION: ApiTokenScopeSelection = { apiAll: false, apiRoutes: [] }

/** Seleção da tela → escopos gravados. */
export function selectionToScopes(selection: ApiTokenScopeSelection): string[] {
    return selection.apiAll ? [API_SCOPE_ALL] : [...new Set(selection.apiRoutes)]
}

/** Escopos gravados → seleção da tela (edição). */
export function scopesToSelection(scopes: readonly string[]): ApiTokenScopeSelection {
    return {
        apiAll: scopes.includes(API_SCOPE_ALL),
        apiRoutes: scopes.filter((scope) => isApiScope(scope) && scope !== API_SCOPE_ALL),
    }
}

// ---------------------------------------------------------------- resumo legível

export type ScopeBadgeTone = "default" | "secondary" | "warning" | "destructive"
export interface ScopeBadge {
    key: string
    label: string
    tone: ScopeBadgeTone
}

export interface ScopeSummary {
    badges: ScopeBadge[]
    lines: string[]
}

const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`

/** Resumo para a tela (badges e frases), a auditoria e os logs. */
export function describeScopes(saved: readonly string[] | null | undefined): ScopeSummary {
    const { scopes, legacy } = effectiveScopes(saved)
    if (legacy) return { badges: [{ key: "legacy", label: "Legado · só whoami", tone: "secondary" }], lines: ["Token antigo, sem escopo: acessa só as rotas livres (GET /api/v1/whoami)."] }
    if (scopes.includes(API_SCOPE_ALL)) return { badges: [{ key: "api", label: "API v1", tone: "default" }], lines: ["API v1: todas as rotas (atuais e futuras)."] }
    const routes = scopes.filter(isApiScope)
    return {
        badges: [{ key: "api", label: `API v1 · ${plural(routes.length, "rota", "rotas")}`, tone: "default" }],
        lines: [`API v1: ${routes.join(", ")}.`],
    }
}
