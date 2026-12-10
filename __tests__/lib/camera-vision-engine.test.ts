/**
 * @vitest-environment happy-dom
 */
import { beforeEach, describe, expect, it, vi } from "vitest"
import type { VisionRequest, VisionResponse } from "@/lib/camera-vision/protocol"

/**
 * Motor do reconhecimento com um worker simulado: no máximo uma análise em andamento por motor, entre aberturas (o
 * quadro excedente é descartado e o bitmap fechado, sem ir ao worker), e a troca da GPU lenta por um worker na CPU.
 */

class FakeWorker {
    static instances: FakeWorker[] = []
    readonly name: string
    sent: VisionRequest[] = []
    terminated = false
    onmessage: ((event: MessageEvent<VisionResponse>) => void) | null = null
    onerror: ((event: ErrorEvent) => void) | null = null
    constructor(_url: URL, options: { name: string }) {
        this.name = options.name
        FakeWorker.instances.push(this)
    }
    postMessage(message: VisionRequest) {
        this.sent.push(message)
    }
    terminate() {
        this.terminated = true
    }
    reply(message: VisionResponse) {
        this.onmessage?.({ data: message } as MessageEvent<VisionResponse>)
    }
    analyses() {
        return this.sent.filter((message): message is Extract<VisionRequest, { type: "analyze" }> => message.type === "analyze")
    }
}

const bitmap = () => ({ close: vi.fn(), width: 320, height: 180 }) as unknown as ImageBitmap & { close: ReturnType<typeof vi.fn> }
const observation = { region: null, sharpness: 0, exposure: { mean: 120, clipped: 0 }, motion: null }
const flush = () => new Promise<void>((resolve) => setTimeout(resolve, 0))

async function loadedEngine() {
    vi.resetModules()
    const { loadVisionEngine } = await import("@/lib/camera-vision/engine")
    const pending = loadVisionEngine("magic-touch")
    await flush()
    const gpu = FakeWorker.instances.at(-1)!
    gpu.reply({ type: "ready", delegate: "GPU" })
    return { engine: await pending, gpu }
}

describe("motor do reconhecimento", () => {
    beforeEach(() => {
        FakeWorker.instances = []
        Object.defineProperty(globalThis, "Worker", { configurable: true, value: FakeWorker })
        Object.defineProperty(globalThis, "OffscreenCanvas", { configurable: true, value: class {} })
        Object.defineProperty(globalThis, "createImageBitmap", { configurable: true, value: vi.fn() })
    })

    it("fechar e reabrir com a primeira análise pendente: o quadro da nova abertura é descartado, sem enfileirar", async () => {
        const { engine, gpu } = await loadedEngine()
        expect(gpu.sent[0]).toMatchObject({ type: "load", delegate: "GPU", api: "legacy" })
        // Abertura 1 manda um quadro e fecha antes da resposta.
        const first = engine.analyze(bitmap(), false)
        // Abertura 2 (mesmo motor, reaproveitado) tenta mandar outros enquanto a 1ª não respondeu.
        const second = bitmap()
        expect(await engine.analyze(second, false)).toBeNull()
        expect(second.close).toHaveBeenCalled()
        expect(await engine.analyze(bitmap(), true)).toBeNull()
        expect(gpu.analyses()).toHaveLength(1)
        // A resposta pendente libera o motor: o próximo quadro vai ao worker.
        gpu.reply({ type: "result", id: gpu.analyses()[0]!.id, observation, ms: 20 })
        expect(await first).toEqual({ observation, ms: 20 })
        const third = engine.analyze(bitmap(), false)
        expect(gpu.analyses()).toHaveLength(2)
        gpu.reply({ type: "result", id: gpu.analyses()[1]!.id, observation, ms: 20 })
        expect(await third).not.toBeNull()
    })

    it("erro na análise também libera o motor", async () => {
        const { engine, gpu } = await loadedEngine()
        const failing = engine.analyze(bitmap(), false)
        gpu.reply({ type: "analyze-error", id: gpu.analyses()[0]!.id, message: "falhou" })
        await expect(failing).rejects.toThrow("falhou")
        void engine.analyze(bitmap(), false)
        expect(gpu.analyses()).toHaveLength(2)
    })

    it("GPU lenta: um worker na CPU assume e o da GPU é encerrado depois do quadro em análise", async () => {
        const { engine, gpu } = await loadedEngine()
        const inFlight = engine.analyze(bitmap(), false)
        gpu.reply({ type: "slow" })
        await flush()
        const cpu = FakeWorker.instances.at(-1)!
        expect(cpu).not.toBe(gpu)
        expect(cpu.sent[0]).toMatchObject({ type: "load", delegate: "CPU" })
        cpu.reply({ type: "ready", delegate: "CPU" })
        await flush()
        expect(engine.delegate).toBe("CPU")
        expect(gpu.terminated).toBe(false)
        gpu.reply({ type: "result", id: gpu.analyses()[0]!.id, observation, ms: 2000 })
        await inFlight
        expect(gpu.terminated).toBe(true)
        void engine.analyze(bitmap(), false)
        expect(cpu.analyses()).toHaveLength(1)
    })

    it("GPU lenta e CPU que falha ao carregar: a GPU continua atendendo e o motivo fica no console", async () => {
        const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined)
        try {
            const { engine, gpu } = await loadedEngine()
            gpu.reply({ type: "slow" })
            await flush()
            const cpu = FakeWorker.instances.at(-1)!
            expect(cpu).not.toBe(gpu)
            cpu.reply({ type: "load-error", message: "Tempo esgotado" })
            await flush()
            expect(warn.mock.calls.map(([message]) => message)).toEqual(["[camera-vision] Falha ao carregar o reconhecimento (magic-touch, CPU): Tempo esgotado"])
            expect(engine.delegate).toBe("GPU")
            expect(gpu.terminated).toBe(false)
            void engine.analyze(bitmap(), false)
            expect(gpu.analyses()).toHaveLength(1)
        } finally {
            warn.mockRestore()
        }
    })

    it("GPU que falha ao carregar: carrega na CPU", async () => {
        vi.resetModules()
        const { loadVisionEngine } = await import("@/lib/camera-vision/engine")
        const pending = loadVisionEngine("interactive-segmentation")
        await flush()
        FakeWorker.instances[0]!.reply({ type: "load-error", message: "Máscara vazia" })
        await flush()
        const cpu = FakeWorker.instances[1]!
        expect(cpu.sent[0]).toMatchObject({ type: "load", delegate: "CPU", api: "split" })
        cpu.reply({ type: "ready", delegate: "CPU" })
        expect((await pending).delegate).toBe("CPU")
        expect(FakeWorker.instances[0]!.terminated).toBe(true)
    })

    it("falha de carga na GPU e na CPU: rejeita e avisa no console o modelo, o delegado e o motivo de cada uma", async () => {
        const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined)
        try {
            vi.resetModules()
            const { loadVisionEngine } = await import("@/lib/camera-vision/engine")
            const pending = loadVisionEngine("magic-touch")
            await flush()
            FakeWorker.instances[0]!.reply({ type: "load-error", message: "Unexpected token 'export'" })
            await flush()
            FakeWorker.instances[1]!.reply({ type: "load-error", message: "Unexpected token 'export'" })
            await expect(pending).rejects.toThrow("Unexpected token 'export'")
            expect(warn.mock.calls.map(([message]) => message)).toEqual([
                "[camera-vision] Falha ao carregar o reconhecimento (magic-touch, GPU): Unexpected token 'export'",
                "[camera-vision] Falha ao carregar o reconhecimento (magic-touch, CPU): Unexpected token 'export'",
            ])
        } finally {
            warn.mockRestore()
        }
    })
})
