import { afterEach, describe, expect, it, vi } from "vitest"
import {
    applyTrackConstraints,
    cameraControls,
    clampZoom,
    continuousFocusConstraints,
    defaultFocusRegionConstraints,
    focusAtConstraints,
    focusRestartConstraints,
    photoConstraints,
    sensorPointOf,
    sensorRotation,
    zoomConstraints,
} from "@/lib/camera"

/** Controles do track da câmera da foto: leitura das capacidades e constraints de foco e zoom, com e sem suporte. */

const fakeTrack = (capabilities: Record<string, unknown> | null, settings: Record<string, unknown> = {}) =>
    ({
        getCapabilities: capabilities === null ? undefined : () => capabilities,
        getSettings: () => settings,
        applyConstraints: vi.fn(async () => undefined),
    }) as unknown as MediaStreamTrack

const setSupported = (supported: Record<string, boolean> | undefined) =>
    Object.defineProperty(navigator, "mediaDevices", { configurable: true, value: supported ? { getSupportedConstraints: () => supported } : undefined })

describe("cameraControls", () => {
    afterEach(() => setSupported(undefined))

    it("lê zoom, modos de foco e foco por ponto", () => {
        setSupported({ pointsOfInterest: true })
        expect(cameraControls(fakeTrack({ zoom: { min: 1, max: 8, step: 0.1 }, focusMode: ["continuous", "single-shot"] }))).toEqual({
            zoom: { min: 1, max: 8, step: 0.1 },
            focusModes: ["continuous", "single-shot"],
            pointsOfInterest: true,
            focusDistance: null,
        })
    })

    it("lê a faixa da distância de foco e a distância atual", () => {
        setSupported({})
        expect(cameraControls(fakeTrack({ focusDistance: { min: 0.1, max: 10 } }, { focusDistance: 0.4 })).focusDistance).toEqual({ min: 0.1, max: 10, current: 0.4 })
        expect(cameraControls(fakeTrack({ focusDistance: { min: 0.1, max: 10 } })).focusDistance).toEqual({ min: 0.1, max: 10, current: null })
        expect(cameraControls(fakeTrack({ focusDistance: { min: 0.1 } })).focusDistance).toBeNull()
    })

    it("sem getCapabilities, sem mediaDevices ou com leitura que falha: nenhum controle", () => {
        expect(cameraControls(fakeTrack(null))).toEqual({ zoom: null, focusModes: [], pointsOfInterest: false, focusDistance: null })
        expect(cameraControls(null)).toEqual({ zoom: null, focusModes: [], pointsOfInterest: false, focusDistance: null })
        const broken = {
            getCapabilities: () => {
                throw new Error("x")
            },
            getSettings: () => ({}),
        } as unknown as MediaStreamTrack
        expect(cameraControls(broken).zoom).toBeNull()
    })

    it("zoom sem faixa útil é ignorado; foco por ponto também vem do getSettings", () => {
        setSupported({})
        expect(cameraControls(fakeTrack({ zoom: { min: 1, max: 1 } })).zoom).toBeNull()
        expect(cameraControls(fakeTrack({}, { pointsOfInterest: [] })).pointsOfInterest).toBe(true)
    })
})

describe("constraints de foco", () => {
    const point = { x: 0.3, y: 0.7 }

    it("com contínuo e single-shot anunciados: o contínuo no ponto (o single-shot não refoca a prévia no Android)", () => {
        expect(focusAtConstraints(point, { zoom: null, focusModes: ["continuous", "single-shot"], pointsOfInterest: true })).toEqual({
            advanced: [{ focusMode: "continuous", pointsOfInterest: [point] }],
        })
        expect(focusAtConstraints(point, { zoom: null, focusModes: ["single-shot", "continuous"], pointsOfInterest: true })).toEqual({
            advanced: [{ focusMode: "continuous", pointsOfInterest: [point] }],
        })
    })

    it("só single-shot com ponto: single-shot no ponto", () => {
        expect(focusAtConstraints(point, { zoom: null, focusModes: ["single-shot"], pointsOfInterest: true })).toEqual({
            advanced: [{ focusMode: "single-shot", pointsOfInterest: [point] }],
        })
    })

    it("sem foco por ponto: null; manual não é usado", () => {
        expect(focusAtConstraints(point, { zoom: null, focusModes: ["continuous", "single-shot"], pointsOfInterest: false })).toBeNull()
        expect(focusAtConstraints(point, { zoom: null, focusModes: ["manual"], pointsOfInterest: true })).toEqual({ advanced: [{ pointsOfInterest: [point] }] })
    })

    it("reinício da busca: manual na distância atual (sem ela, no máximo); sem manual, sem faixa ou sem contínuo, null", () => {
        const focusModes = ["continuous", "manual"]
        expect(focusRestartConstraints({ zoom: null, focusModes, pointsOfInterest: true, focusDistance: { min: 0.1, max: 10, current: 0.4 } })).toEqual({
            advanced: [{ focusMode: "manual", focusDistance: 0.4 }],
        })
        expect(focusRestartConstraints({ zoom: null, focusModes, pointsOfInterest: true, focusDistance: { min: 0.1, max: 10, current: null } })).toEqual({
            advanced: [{ focusMode: "manual", focusDistance: 10 }],
        })
        expect(focusRestartConstraints({ zoom: null, focusModes: ["continuous"], pointsOfInterest: true, focusDistance: { min: 0.1, max: 10, current: 0.4 } })).toBeNull()
        expect(focusRestartConstraints({ zoom: null, focusModes, pointsOfInterest: true, focusDistance: null })).toBeNull()
        expect(focusRestartConstraints({ zoom: null, focusModes: ["manual"], pointsOfInterest: true, focusDistance: { min: 0.1, max: 10, current: 0.4 } })).toBeNull()
    })

    it("volta ao contínuo só quando o track tem contínuo", () => {
        expect(continuousFocusConstraints({ zoom: null, focusModes: ["continuous"], pointsOfInterest: false })).toEqual({ advanced: [{ focusMode: "continuous" }] })
        expect(continuousFocusConstraints({ zoom: null, focusModes: [], pointsOfInterest: false })).toBeNull()
    })
})

describe("zoom e aplicação", () => {
    it("limita à faixa e arredonda pelo step", () => {
        const range = { min: 1, max: 8, step: 0.5 }
        expect(clampZoom(12, range)).toBe(8)
        expect(clampZoom(0.2, range)).toBe(1)
        expect(clampZoom(2.3, range)).toBe(2.5)
        expect(clampZoom(2.3, { min: 1, max: 4, step: 0 })).toBe(2.3)
        expect(zoomConstraints(3.1, range)).toEqual({ advanced: [{ zoom: 3 }] })
    })

    it("applyTrackConstraints não deixa a falha subir", async () => {
        const track = fakeTrack({})
        ;(track.applyConstraints as ReturnType<typeof vi.fn>).mockRejectedValueOnce(new Error("OverconstrainedError"))
        await expect(applyTrackConstraints(track, { advanced: [] })).resolves.toBe(false)
        await expect(applyTrackConstraints(track, { advanced: [] })).resolves.toBe(true)
    })

    it("a foto pede sempre a traseira (exact e, na reserva, ideal) e, quando pedido, o acesso ao zoom", () => {
        expect(photoConstraints()).toEqual({ video: { facingMode: { exact: "environment" }, width: { ideal: 3840 }, height: { ideal: 2160 } }, audio: false })
        expect((photoConstraints("ideal").video as MediaTrackConstraints).facingMode).toEqual({ ideal: "environment" })
        expect((photoConstraints("exact", true).video as { zoom?: unknown }).zoom).toBe(true)
    })

    it("o leitor de código de barras pede 1080p; a foto continua até 4K", () => {
        expect(photoConstraints("exact", false, "scanner")).toEqual({ video: { facingMode: { exact: "environment" }, width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: false })
        expect(photoConstraints("exact", false, "photo")).toEqual(photoConstraints())
    })
})

describe("eixos do sensor e região padrão", () => {
    it("rotação: 0 onde o quadro não é girado; no Android, a traseira assumida a 90° menos a rotação da tela; ChromeOS sem ponto", () => {
        const android = "Mozilla/5.0 (Linux; Android 14; Pixel 8) Chrome/131"
        expect(sensorRotation({ platform: "Windows", userAgent: "Mozilla/5.0 (Windows NT 10.0) Chrome/131", screenAngle: 0 })).toBe(0)
        expect(sensorRotation({ platform: "", userAgent: "Mozilla/5.0 (Macintosh) Safari/605", screenAngle: 0 })).toBe(0)
        expect(sensorRotation({ platform: "Android", userAgent: "", screenAngle: 0 })).toBe(90)
        expect(sensorRotation({ platform: "", userAgent: android, screenAngle: 0 })).toBe(90)
        expect(sensorRotation({ platform: "", userAgent: android, screenAngle: 90 })).toBe(0)
        expect(sensorRotation({ platform: "", userAgent: android, screenAngle: 270 })).toBe(180)
        expect(sensorRotation({ platform: "", userAgent: android, screenAngle: 180 })).toBe(270)
        expect(sensorRotation({ platform: "Chrome OS", userAgent: "", screenAngle: 0 })).toBeNull()
        expect(sensorRotation({ platform: "", userAgent: "Mozilla/5.0 (X11; CrOS x86_64 14541.0.0) Chrome/131", screenAngle: 0 })).toBeNull()
    })

    it("converte o ponto exibido para os eixos do sensor nos quatro ângulos; o centro não muda e o resultado fica em [0,1]", () => {
        const point = { x: 0.2, y: 0.1 }
        const close = (actual: { x: number; y: number }, expected: { x: number; y: number }) => {
            expect(actual.x).toBeCloseTo(expected.x)
            expect(actual.y).toBeCloseTo(expected.y)
        }
        close(sensorPointOf(point, 0), { x: 0.2, y: 0.1 })
        close(sensorPointOf(point, 90), { x: 0.1, y: 0.8 })
        close(sensorPointOf(point, 180), { x: 0.8, y: 0.9 })
        close(sensorPointOf(point, 270), { x: 0.9, y: 0.2 })
        for (const rotation of [0, 90, 180, 270] as const) expect(sensorPointOf({ x: 0.5, y: 0.5 }, rotation)).toEqual({ x: 0.5, y: 0.5 })
        expect(sensorPointOf({ x: 1.2, y: -0.3 }, 90)).toEqual({ x: 0, y: 0 })
    })

    it("a região padrão troca a região tocada pelo centro, no contínuo; sem foco por ponto ou sem contínuo, null", () => {
        expect(defaultFocusRegionConstraints({ zoom: null, focusModes: ["continuous"], pointsOfInterest: true })).toEqual({
            advanced: [{ focusMode: "continuous", pointsOfInterest: [{ x: 0.5, y: 0.5 }] }],
        })
        expect(defaultFocusRegionConstraints({ zoom: null, focusModes: ["continuous"], pointsOfInterest: false })).toBeNull()
        expect(defaultFocusRegionConstraints({ zoom: null, focusModes: ["single-shot"], pointsOfInterest: true })).toBeNull()
    })
})
