import { NextResponse } from "next/server"
import { buildPublicApiSpec } from "@/features/public-api/openapi/spec"

/**
 * GET /api/openapi.json — especificação OpenAPI 3.1 da API interna (pública, sem token: só o contrato, nenhum dado
 * nem segredo). É a `swaggerUrl` gerenciada da integração API interna.
 */
export const dynamic = "force-dynamic"

export async function GET() {
    return NextResponse.json(buildPublicApiSpec(), {
        headers: { "Cache-Control": "public, max-age=300", "Access-Control-Allow-Origin": "*" },
    })
}
