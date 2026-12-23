import { createServer, type IncomingMessage, type ServerResponse } from "node:http"
import { logger } from "@/lib/logger"
import { enableOperationMetrics } from "./operations"

const shared = globalThis as typeof globalThis & { fomiaMetricsServer?: ReturnType<typeof createServer> }

function renderMetrics() {
    const counters = enableOperationMetrics()
    const memory = process.memoryUsage()
    const cpu = process.cpuUsage()
    const lines: string[] = []
    for (const [name, type, value] of [
        ["process_resident_memory_bytes", "gauge", memory.rss],
        ["nodejs_heap_size_used_bytes", "gauge", memory.heapUsed],
        ["process_cpu_seconds_total", "counter", (cpu.user + cpu.system) / 1e6],
        ["process_uptime_seconds", "gauge", process.uptime()],
    ] as const) {
        lines.push(`# TYPE ${name} ${type}`, `${name} ${value}`)
    }
    for (const [name, type, field] of [
        ["fomia_operations_total", "counter", "total"],
        ["fomia_operation_failures_total", "counter", "failures"],
        ["fomia_operation_duration_seconds_total", "counter", "seconds"],
        ["fomia_operations_in_progress", "gauge", "active"],
    ] as const) {
        lines.push(`# TYPE ${name} ${type}`)
        for (const [operation, values] of counters) lines.push(`${name}{operation="${operation}"} ${values[field]}`)
    }
    return lines.join("\n") + "\n"
}

export function serveMetrics(req: IncomingMessage, res: ServerResponse) {
    const address = req.socket.remoteAddress?.replace(/^::ffff:/i, "")
    res.setHeader("Cache-Control", "no-store")
    if (address !== "192.168.176.10") return res.writeHead(403).end()
    if (req.url !== "/metrics") return res.writeHead(404).end()
    if (req.method !== "GET") return res.writeHead(405, { Allow: "GET" }).end()
    res.writeHead(200, { "Content-Type": "text/plain; version=0.0.4; charset=utf-8" }).end(renderMetrics())
}

export function startMetricsServer() {
    if (shared.fomiaMetricsServer) return
    enableOperationMetrics()
    const server = createServer(serveMetrics)
    shared.fomiaMetricsServer = server
    server.on("error", (err) => {
        if (!server.listening) delete shared.fomiaMetricsServer
        logger.error({ err }, "Falha no servidor interno de métricas")
    })
    server.listen(9464, "0.0.0.0").unref()
}
