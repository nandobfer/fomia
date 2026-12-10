import { createHash } from "node:crypto"
import { existsSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import { visibleFrameRect } from "@/lib/camera-frame"
import { CROP_MARGIN, captureTarget, expandRect, rectToFrame } from "@/lib/camera-vision/crop"
import { GPU_HOPELESS_MS, GPU_SLOW_MS, gpuSpeedProbe } from "@/lib/camera-vision/delegate"
import { CAMERA_VISION_MODELS, MEDIAPIPE_ASSETS_DIR, MEDIAPIPE_VERSION, MEDIAPIPE_WASM_BYTES, MEDIAPIPE_WASM_DIR, MEDIAPIPE_WASM_FILES } from "@/lib/camera-vision/models"
import { applyHomography, homography, warpPerspective, warpSize } from "@/lib/camera-vision/perspective"
import type { Quad, VisionRegion } from "@/lib/camera-vision/region"

/** Recorte da foto: margem, conversão para o quadro cheio, nota endireitada, delegado do modelo e arquivos servidos. */

const region = (extra: Partial<VisionRegion> = {}): VisionRegion => ({ rect: { x: 0.25, y: 0.3, width: 0.5, height: 0.4 }, coverage: 0.2, touchesEdge: false, closeUp: false, quad: null, ...extra })
/** Quadro 1920×1080 numa tela em pé 390×844 (cover): a área visível é uma faixa vertical do centro. */
const VISIBLE = visibleFrameRect({ videoWidth: 1920, videoHeight: 1080, viewWidth: 390, viewHeight: 844 })!

describe("margem e conversão", () => {
    it(`margem de ${CROP_MARGIN * 100}% de cada lado, sem passar da área visível`, () => {
        const rect = expandRect({ x: 0.25, y: 0.3, width: 0.5, height: 0.4 })
        expect(rect.x).toBeCloseTo(0.25 - 0.5 * CROP_MARGIN, 10)
        expect(rect.width).toBeCloseTo(0.5 * (1 + 2 * CROP_MARGIN), 10)
        expect(rect.y).toBeCloseTo(0.3 - 0.4 * CROP_MARGIN, 10)
        expect(expandRect({ x: 0, y: 0.01, width: 1, height: 0.98 })).toEqual({ x: 0, y: 0, width: 1, height: 1 })
    })

    it("normalizado na área visível → pixels do quadro (cover e zoom digital descontados)", () => {
        expect(rectToFrame({ x: 0, y: 0, width: 1, height: 1 }, VISIBLE)).toEqual(VISIBLE)
        const zoomed = visibleFrameRect({ videoWidth: 1920, videoHeight: 1080, viewWidth: 390, viewHeight: 844, digitalZoom: 2 })!
        const center = rectToFrame({ x: 0.25, y: 0.25, width: 0.5, height: 0.5 }, zoomed)
        expect(center.x + center.width / 2).toBeCloseTo(960, 6)
        expect(center.width).toBeCloseTo(zoomed.width / 2, 6)
    })
})

describe("o que a foto salva", () => {
    it("sem objeto ou de perto: a área visível", () => {
        expect(captureTarget(null, VISIBLE, "produto")).toEqual({ crop: VISIBLE, quad: null })
        expect(captureTarget(region({ closeUp: true }), VISIBLE, "nota")).toEqual({ crop: VISIBLE, quad: null })
    })

    it("produto: o retângulo com margem, mesmo que haja cantos", () => {
        const quad: Quad = [
            { x: 0.3, y: 0.3 },
            { x: 0.7, y: 0.32 },
            { x: 0.68, y: 0.7 },
            { x: 0.28, y: 0.68 },
        ]
        const target = captureTarget(region({ quad }), VISIBLE, "produto")
        expect(target.quad).toBeNull()
        expect(target.crop).toEqual(rectToFrame(expandRect(region().rect), VISIBLE))
    })

    it("nota com os 4 cantos: o quadrilátero em pixels do quadro, dentro do recorte desenhado", () => {
        const quad: Quad = [
            { x: 0.3, y: 0.3 },
            { x: 0.7, y: 0.32 },
            { x: 0.68, y: 0.7 },
            { x: 0.28, y: 0.68 },
        ]
        const target = captureTarget(region({ quad }), VISIBLE, "nota")
        expect(target.quad).toHaveLength(4)
        for (const corner of target.quad!) {
            expect(corner.x).toBeGreaterThanOrEqual(target.crop.x)
            expect(corner.x).toBeLessThanOrEqual(target.crop.x + target.crop.width)
            expect(corner.y).toBeGreaterThanOrEqual(target.crop.y)
            expect(corner.y).toBeLessThanOrEqual(target.crop.y + target.crop.height)
        }
        // Cantos afastados do centro (margem), na mesma ordem.
        expect(target.quad![0]!.x).toBeLessThan(VISIBLE.x + 0.3 * VISIBLE.width)
        expect(target.quad![2]!.y).toBeGreaterThan(VISIBLE.y + 0.7 * VISIBLE.height)
    })

    it("nota sem cantos confiáveis: retângulo com margem", () => {
        expect(captureTarget(region(), VISIBLE, "nota")).toEqual({ crop: rectToFrame(expandRect(region().rect), VISIBLE), quad: null })
    })
})

describe("nota endireitada", () => {
    const corners = [
        { x: 10, y: 5 },
        { x: 90, y: 15 },
        { x: 80, y: 95 },
        { x: 5, y: 80 },
    ] as const

    it("a homografia leva os 4 cantos ao retângulo", () => {
        const target = [
            { x: 0, y: 0 },
            { x: 200, y: 0 },
            { x: 200, y: 300 },
            { x: 0, y: 300 },
        ]
        const h = homography(corners, target)!
        corners.forEach((corner, index) => {
            const mapped = applyHomography(h, corner)
            expect(mapped.x).toBeCloseTo(target[index]!.x, 6)
            expect(mapped.y).toBeCloseTo(target[index]!.y, 6)
        })
        expect(homography([corners[0], corners[0], corners[0], corners[0]], target)).toBeNull()
    })

    it("o tamanho vem do maior de cada par de lados opostos", () => {
        // Largura: topo (80, 10) × base (75, 15); altura: esquerda (5, 75) × direita (10, 80).
        expect(warpSize(corners)).toEqual({ width: Math.round(Math.max(Math.hypot(80, 10), Math.hypot(75, 15))), height: Math.round(Math.max(Math.hypot(5, 75), Math.hypot(10, 80))) })
    })

    it("com os cantos da própria imagem, a saída é a imagem", () => {
        const data = new Uint8ClampedArray(4 * 4 * 4)
        for (let i = 0; i < 16; i++) data.set([i * 10, 255 - i * 10, (i * 37) % 256, 255], i * 4)
        const full = [
            { x: 0, y: 0 },
            { x: 4, y: 0 },
            { x: 4, y: 4 },
            { x: 0, y: 4 },
        ] as const
        const out = warpPerspective({ data, width: 4, height: 4 }, full, 4, 4)!
        expect(Array.from(out.data)).toEqual(Array.from(data))
    })

    it("um quadrilátero inclinado vira o retângulo de cima a baixo (amostra os pixels do papel)", () => {
        // Papel branco (quadrilátero) sobre fundo preto: a saída fica toda clara.
        const size = 40
        const data = new Uint8ClampedArray(size * size * 4)
        const paper = [
            { x: 8, y: 4 },
            { x: 34, y: 8 },
            { x: 30, y: 36 },
            { x: 4, y: 32 },
        ] as const
        const inside = (x: number, y: number) => paper.every((a, i) => {
            const b = paper[(i + 1) % 4]!
            return (b.x - a.x) * (y - a.y) - (b.y - a.y) * (x - a.x) >= 0
        })
        for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) data.set(inside(x + 0.5, y + 0.5) ? [250, 250, 250, 255] : [0, 0, 0, 255], (y * size + x) * 4)
        const out = warpPerspective({ data, width: size, height: size }, paper, 20, 20)!
        let dark = 0
        for (let i = 0; i < out.data.length; i += 4) if (out.data[i]! < 128) dark++
        // Só a borda pode pegar um pouco do fundo na interpolação.
        expect(dark / (20 * 20)).toBeLessThan(0.1)
    })
})

describe("delegado do modelo", () => {
    it("ignora o primeiro quadro e decide pela mediana dos seguintes", () => {
        const fast = gpuSpeedProbe()
        expect([5000, 100, 120, 110].map(fast)).toEqual([null, null, null, false])
        const slow = gpuSpeedProbe()
        expect([50, GPU_SLOW_MS + 100, GPU_SLOW_MS + 200, GPU_SLOW_MS + 50].map(slow)).toEqual([null, null, null, true])
        // Decide uma vez só.
        expect(slow(10_000)).toBeNull()
    })

    it("um quadro muito lento (GPU emulada) decide na hora", () => {
        const probe = gpuSpeedProbe()
        expect([100, GPU_HOPELESS_MS + 1].map(probe)).toEqual([null, true])
    })
})

describe("WASM e modelos hospedados no app", () => {
    const sha256 = (path: string) => createHash("sha256").update(readFileSync(join(process.cwd(), "public", path))).digest("hex")

    it("o WASM em public/ é o da versão instalada do MediaPipe (atualizou o pacote, troque os arquivos e a pasta)", () => {
        const installed = JSON.parse(readFileSync(join(process.cwd(), "node_modules/@mediapipe/tasks-vision/package.json"), "utf8")) as { version: string }
        expect(installed.version).toBe(MEDIAPIPE_VERSION)
        for (const file of MEDIAPIPE_WASM_FILES) {
            const fromPackage = createHash("sha256").update(readFileSync(join(process.cwd(), "node_modules/@mediapipe/tasks-vision/wasm", file))).digest("hex")
            expect(sha256(`${MEDIAPIPE_WASM_DIR}/${file}`)).toBe(fromPackage)
        }
        expect(readFileSync(join(process.cwd(), "public", MEDIAPIPE_WASM_DIR, MEDIAPIPE_WASM_FILES[1])).length).toBe(MEDIAPIPE_WASM_BYTES)
    })

    it("cada modelo confere com o SHA-256 e o tamanho do catálogo (o nome do arquivo leva o começo do hash)", () => {
        for (const model of Object.values(CAMERA_VISION_MODELS)) {
            expect(sha256(model.path)).toBe(model.sha256)
            expect(readFileSync(join(process.cwd(), "public", model.path)).length).toBe(model.bytes)
            expect(model.path).toContain(model.sha256.slice(0, 8))
        }
    })

    it("nenhuma URL pedida pelo worker repete as da r1, que podiam ter um 307 para o login guardado por um ano", () => {
        const r1 = new Set([
            "/vendor/mediapipe/1.3.0/vision_wasm_module_internal.js",
            "/vendor/mediapipe/1.3.0/vision_wasm_module_internal.wasm",
            "/vendor/mediapipe/models/magic_touch-e24338a7.tflite",
            "/vendor/mediapipe/models/interactive_segmentation-38431bc6.task",
        ])
        const requested = [...MEDIAPIPE_WASM_FILES.map((file) => `${MEDIAPIPE_WASM_DIR}/${file}`), ...Object.values(CAMERA_VISION_MODELS).map((model) => model.path)]
        for (const url of requested) {
            expect(url.startsWith(`${MEDIAPIPE_ASSETS_DIR}/`)).toBe(true)
            expect(r1.has(url)).toBe(false)
            expect(existsSync(join(process.cwd(), "public", url))).toBe(true)
        }
        for (const url of r1) expect(existsSync(join(process.cwd(), "public", url))).toBe(false)
    })
})
