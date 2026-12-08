import { NextResponse } from "next/server"
import pkg from "../../../../package.json"
import { APP_SLUG } from "@/lib/app"

export const dynamic = "force-dynamic"

/**
 * GET /api/health — saúde do PROCESSO (pública, usada pelo `healthcheck` do Compose e pelo monitoramento). Não consulta banco
 * nem serviços externos: indisponibilidade deles não deixa o container `unhealthy`.
 */
export function GET() {
    return NextResponse.json({ status: "ok", name: APP_SLUG, version: pkg.version })
}
