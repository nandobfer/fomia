import { describe, expect, it } from "vitest"
import { DIGITAL_ZOOM_MAX, viewPointToFrame, visibleFrameRect } from "@/lib/camera-frame"

/** Geometria da prévia em tela cheia: o recorte visível (cover + zoom digital) e o ponto tocado no quadro. */

const portrait = { videoWidth: 1080, videoHeight: 1920, viewWidth: 390, viewHeight: 844 }

describe("visibleFrameRect", () => {
    it("quadro mais largo que a tela: altura inteira e a faixa central", () => {
        const rect = visibleFrameRect({ videoWidth: 1920, videoHeight: 1080, viewWidth: 390, viewHeight: 844 })!
        expect(rect.height).toBe(1080)
        expect(rect.width).toBeCloseTo((1080 * 390) / 844)
        expect(rect.x).toBeCloseTo((1920 - rect.width) / 2)
        expect(rect.y).toBe(0)
    })

    it("quadro mais alto que a tela: largura inteira e a faixa central na altura", () => {
        const rect = visibleFrameRect({ videoWidth: 1080, videoHeight: 1920, viewWidth: 400, viewHeight: 400 })!
        expect(rect).toEqual({ x: 0, y: 420, width: 1080, height: 1080 })
    })

    it("zoom digital 2× pega metade do recorte, centralizado", () => {
        const full = visibleFrameRect(portrait)!
        const zoomed = visibleFrameRect({ ...portrait, digitalZoom: 2 })!
        expect(zoomed.width).toBeCloseTo(full.width / 2)
        expect(zoomed.height).toBeCloseTo(full.height / 2)
        expect(zoomed.x + zoomed.width / 2).toBeCloseTo(540)
        expect(zoomed.y + zoomed.height / 2).toBeCloseTo(960)
    })

    it("sem medida da prévia vale o quadro inteiro; sem quadro, nada; zoom abaixo de 1 vira 1", () => {
        expect(visibleFrameRect({ videoWidth: 1920, videoHeight: 1080, viewWidth: 0, viewHeight: 0 })).toEqual({ x: 0, y: 0, width: 1920, height: 1080 })
        expect(visibleFrameRect({ videoWidth: 0, videoHeight: 0, viewWidth: 390, viewHeight: 844 })).toBeNull()
        expect(visibleFrameRect({ ...portrait, digitalZoom: 0.5 })).toEqual(visibleFrameRect(portrait))
        expect(DIGITAL_ZOOM_MAX).toBe(4)
    })
})

describe("viewPointToFrame", () => {
    it("o centro da tela é o centro do quadro, com e sem zoom", () => {
        expect(viewPointToFrame({ x: 195, y: 422 }, portrait)).toEqual({ x: 0.5, y: 0.5 })
        expect(viewPointToFrame({ x: 195, y: 422 }, { ...portrait, digitalZoom: 3 })).toEqual({ x: 0.5, y: 0.5 })
    })

    it("o canto da tela vai para a borda do recorte, não do quadro", () => {
        const rect = visibleFrameRect(portrait)!
        const corner = viewPointToFrame({ x: 0, y: 0 }, portrait)!
        expect(corner.x).toBeCloseTo(rect.x / 1080)
        expect(corner.x).toBeGreaterThan(0)
        expect(corner.y).toBe(0)
        const zoomed = viewPointToFrame({ x: 0, y: 0 }, { ...portrait, digitalZoom: 2 })!
        expect(zoomed.x).toBeGreaterThan(corner.x)
        expect(zoomed.y).toBeCloseTo(0.25)
    })

    it("o ponto nunca sai de 0–1; sem quadro, null", () => {
        expect(viewPointToFrame({ x: -50, y: 2000 }, portrait)).toEqual({ x: expect.any(Number), y: 1 })
        const outside = viewPointToFrame({ x: -50, y: -50 }, portrait)!
        expect(outside.x).toBeGreaterThanOrEqual(0)
        expect(outside.y).toBe(0)
        expect(viewPointToFrame({ x: 1, y: 1 }, { ...portrait, videoWidth: 0 })).toBeNull()
    })
})
