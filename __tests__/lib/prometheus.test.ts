import { Server, type IncomingMessage, type ServerResponse } from "node:http"
import { afterEach, describe, expect, it, vi } from "vitest"
import { register } from "@/instrumentation"
import { measureOperation } from "@/lib/observability/operations"
import { serveMetrics } from "@/lib/observability/prometheus"

vi.mock("@/lib/integrations/scheduler", () => ({ startCronScheduler: vi.fn() }))
vi.mock("@nandobfer/integracoes/ia/server", () => ({ streamAi: vi.fn() }))

const prometheus = "192.168.176.10"
function scrape(remoteAddress: string | undefined, url = "/metrics", method = "GET") {
    const req = { socket: { remoteAddress }, headers: { "x-forwarded-for": prometheus, "x-real-ip": prometheus }, url, method } as IncomingMessage
    const res = { setHeader: vi.fn(), writeHead: vi.fn().mockReturnThis(), end: vi.fn() }
    serveMetrics(req, res as unknown as ServerResponse)
    return { status: res.writeHead.mock.calls[0][0], body: res.end.mock.calls[0][0] as string | undefined }
}

afterEach(() => {
    vi.unstubAllEnvs()
    vi.restoreAllMocks()
})

describe("Prometheus interno", () => {
    it("inicia uma vez no Node de produção, fora de build, prévia e desenvolvimento", async () => {
        const listen = vi.spyOn(Server.prototype, "listen").mockReturnThis()
        vi.stubEnv("NEXT_RUNTIME", "nodejs")
        vi.stubEnv("APP_PREVIEW", "0")
        vi.stubEnv("NODE_ENV", "development")
        await register()
        vi.stubEnv("NODE_ENV", "production")
        vi.stubEnv("NEXT_PHASE", "phase-production-build")
        await register()
        vi.stubEnv("NEXT_PHASE", "phase-production-server")
        vi.stubEnv("APP_PREVIEW", "1")
        await register()
        vi.stubEnv("APP_PREVIEW", "0")
        vi.stubEnv("NEXT_RUNTIME", "edge")
        await register()
        expect(listen).not.toHaveBeenCalled()
        vi.stubEnv("NEXT_RUNTIME", "nodejs")
        await register()
        await register()
        expect(listen).toHaveBeenCalledExactlyOnceWith(9464, "0.0.0.0")
    })

    it("só aceita o socket do coletor e GET /metrics exato, mesmo com cabeçalhos forjados", () => {
        for (const address of [undefined, "127.0.0.1", "192.168.176.11", "::ffff:192.168.176.100"]) {
            expect(scrape(address)).toEqual({ status: 403, body: undefined })
        }
        expect(scrape(prometheus, "/metrics?key=123").status).toBe(404)
        expect(scrape(prometheus, "/metrics", "POST").status).toBe(405)
        expect(scrape(`::ffff:${prometheus}`).status).toBe(200)
        expect(scrape(prometheus).status).toBe(200)
    })

    it("mede operações em curso e concluídas, falha retornada pelo chef e exceção sem expor o conteúdo", async () => {
        const { runChef } = await import("@/features/receitas/server/chef")
        const initial = scrape(prometheus).body!
        expect(initial).toMatch(/process_resident_memory_bytes \d+/)
        expect(initial).toMatch(/process_cpu_seconds_total [\d.]+/)
        expect(initial).toContain('fomia_operations_total{operation="recipe_cook"} 0\n')
        const now = vi.spyOn(performance, "now").mockReturnValue(1000)
        const result = await measureOperation("recipe_cook", async () => {
            expect(scrape(prometheus).body).toContain('fomia_operations_in_progress{operation="recipe_cook"} 1\n')
            now.mockReturnValue(1250)
            return "segredo"
        })
        expect(result).toBe("segredo")
        const error = new Error("segredo")
        await expect(measureOperation("recipe_cook", async () => { throw error })).rejects.toBe(error)
        const failed = await runChef({ userId: "segredo", generationId: "segredo", tipo: "ajustar", settings: {} } as Parameters<typeof runChef>[0])
        expect(failed.kind).toBe("erro")
        const body = scrape(prometheus).body!
        expect(body).toContain('fomia_operations_total{operation="recipe_cook"} 2\n')
        expect(body).toContain('fomia_operations_in_progress{operation="recipe_cook"} 0\n')
        expect(body).toContain('fomia_operation_failures_total{operation="recipe_cook"} 1\n')
        expect(body).toContain('fomia_operation_failures_total{operation="recipe_adjust"} 1\n')
        expect(body).toContain('fomia_operation_duration_seconds_total{operation="recipe_cook"} 0.25\n')
        expect(body).not.toMatch(/segredo|provedor/i)
    })
})
