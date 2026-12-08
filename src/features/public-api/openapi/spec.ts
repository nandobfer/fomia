import { z } from "zod"
import { BASE_PATH } from "@/lib/base-path"
import { APP_NAME } from "@/lib/app"
import packageJson from "../../../../package.json"
import { API_SCOPE_ALL } from "@/features/integrations/api-tokens/scopes"
import { API_TOKEN_SECURITY_SCHEME, publicRouteScope } from "../routes"
import { whoAmIResponseSchema } from "../schemas"

/**
 * Especificação OpenAPI 3.1 da API interna: os endpoints públicos do app autenticados apenas por
 * token de sistema (Integrações › API interna). Corpos e respostas saem dos MESMOS schemas Zod
 * usados pelas rotas (`z.toJSONSchema`).
 *
 * REGRA (AGENTS.md): toda rota pública por token entra aqui. Criar, alterar ou remover uma rota
 * exige atualizar este arquivo — e `PUBLIC_TOKEN_ROUTES` — no mesmo commit.
 */

type JsonObject = Record<string, unknown>

export const SECURITY_SCHEMES = {
    apiToken: API_TOKEN_SECURITY_SCHEME,
} as const

/** Catálogo de escopos do token de sistema (descrição do esquema `apiToken`). */
export const API_TOKEN_SCOPE_DOCS: readonly { scope: string; description: string }[] = [
    { scope: API_SCOPE_ALL, description: "Todas as rotas da API v1 que exigem escopo (atuais e futuras)." },
    { scope: "api:v1:<recurso>", description: "Uma rota da API v1 (o escopo exigido aparece em cada operação)." },
]

/** Segurança e escopo exigido de uma operação por token (`scope: null` = qualquer token válido). */
export function tokenOperationSecurity(scope: string | null): JsonObject {
    return {
        security: [{ [SECURITY_SCHEMES.apiToken]: scope ? [scope] : [] }],
        "x-required-scope": scope,
    }
}

export const scopeSentence = (scope: string | null) => (scope ? `Escopo exigido: \`${scope}\` (ou \`${API_SCOPE_ALL}\`).` : "Escopo exigido: nenhum — qualquer token válido.")

export const insufficientScopeResponse = (required: string) => ({
    description: "Token válido, mas sem o escopo exigido pela operação.",
    content: {
        "application/json": {
            schema: { $ref: "#/components/schemas/ApiError" },
            example: { success: false, error: `Este token não tem o escopo ${required}. Edite os escopos em Integrações › API interna.`, code: "INSUFFICIENT_SCOPE", details: { required } },
        },
    },
})

/** Rotas públicas por token documentadas (com o escopo de cada uma): `../routes.ts`. */
export { PUBLIC_TOKEN_ROUTES } from "../routes"

const ref = (name: string) => ({ $ref: `#/components/schemas/${name}` })

const jsonContent = (schema: JsonObject, example?: unknown) => ({
    "application/json": { schema, ...(example !== undefined ? { example } : {}) },
})

/** JSON Schema de um schema Zod, sem o `$schema` do documento. */
function fromZod(schema: z.ZodType, io: "input" | "output" = "output"): JsonObject {
    const { $schema: _ignored, ...json } = z.toJSONSchema(schema, { io, unrepresentable: "any" }) as JsonObject
    void _ignored
    return json
}

const errorResponse = (description: string, error: string, code?: string) => ({
    description,
    content: jsonContent(ref("ApiError"), { success: false, error, ...(code ? { code } : {}) }),
})

export interface PublicApiSpecOptions {
    /** Sobrescreve a versão (testes). Padrão: `version` do `package.json`. */
    version?: string
}

export function buildPublicApiSpec(options: PublicApiSpecOptions = {}): JsonObject {
    const version = options.version ?? packageJson.version
    const whoamiScope = publicRouteScope("/api/v1/whoami")

    return {
        openapi: "3.1.0",
        info: {
            title: `API interna do ${APP_NAME}`,
            version,
            description: [
                `Endpoints públicos do ${APP_NAME} autenticados por token de sistema, para scripts, agentes e outros sistemas.`,
                "",
                "`Authorization: Bearer mt_sys_…` com um token gerado em Integrações › API interna. O valor aparece uma única vez,",
                "ao gerar; token revogado não volta e token expirado deixa de valer.",
                "",
                "**Escopos**: cada token recebe escopos (catálogo no esquema de segurança `apiToken`). Cada operação mostra o escopo",
                "exigido (`security` e `x-required-scope`). Token ausente, inválido, revogado ou expirado → 401 `UNAUTHENTICATED`;",
                "token válido sem o escopo → 403 `INSUFFICIENT_SCOPE`. Token antigo, sem escopo gravado, acessa só as rotas livres.",
            ].join("\n"),
        },
        servers: [{ url: BASE_PATH || "/", description: "Mesmo host desta documentação (com o subcaminho público do app)" }],
        tags: [{ name: "Token", description: "Conferência do token de sistema." }],
        paths: {
            "/api/v1/whoami": {
                get: {
                    operationId: "whoAmI",
                    tags: ["Token"],
                    summary: "Confere o token",
                    description: [
                        "Responde com o nome, o prefixo, os escopos e a expiração do token usado na chamada. Útil para validar a configuração de um cliente.",
                        "",
                        scopeSentence(whoamiScope),
                    ].join("\n"),
                    ...tokenOperationSecurity(whoamiScope),
                    responses: {
                        "200": {
                            description: "Token válido.",
                            content: jsonContent(ref("WhoAmIResponse"), {
                                success: true,
                                data: { token: { id: "66f0c0ffee0000000000abcd", nome: "Script de relatórios", prefixo: "mt_sys_AbCdEfGh", escopos: [API_SCOPE_ALL], legado: false, expiraEm: null } },
                            }),
                        },
                        "401": errorResponse("Token ausente, inválido, revogado ou expirado.", "Token ausente, inválido, revogado ou expirado", "UNAUTHENTICATED"),
                        ...(whoamiScope ? { "403": insufficientScopeResponse(whoamiScope) } : {}),
                    },
                },
            },
        },
        components: {
            securitySchemes: {
                [SECURITY_SCHEMES.apiToken]: {
                    type: "http",
                    scheme: "bearer",
                    description: [
                        "Token de sistema (`mt_sys_…`) gerado em Integrações › API interna, com escopos:",
                        "",
                        ...API_TOKEN_SCOPE_DOCS.map((item) => `- \`${item.scope}\` — ${item.description}`),
                        "",
                        "Token sem escopo gravado (legado) acessa só as rotas livres. Pelo menos um escopo por token; a expiração é opcional.",
                    ].join("\n"),
                },
            },
            schemas: {
                WhoAmIResponse: {
                    type: "object",
                    properties: { success: { const: true }, data: fromZod(whoAmIResponseSchema) },
                    required: ["success", "data"],
                },
                ApiError: {
                    type: "object",
                    properties: { success: { const: false }, error: { type: "string" }, code: { type: "string" }, details: {} },
                    required: ["success", "error"],
                },
            },
        },
    }
}
