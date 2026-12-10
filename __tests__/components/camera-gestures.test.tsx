/**
 * @vitest-environment happy-dom
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { useCameraGestures, type CameraGestureHandlers } from "@/components/ui/camera/use-camera-gestures"

/** Gestos da prévia: toque na hora, duplo toque no lugar do segundo toque, pinça sem toque e arraste que não é toque. */

function Surface(props: CameraGestureHandlers) {
    const gestures = useCameraGestures(props)
    return <div data-testid="surface" {...gestures} />
}

const surface = () => screen.getByTestId("surface")
const fire = (type: "pointerDown" | "pointerMove" | "pointerUp" | "pointerCancel", pointerId: number, clientX: number, clientY: number) =>
    fireEvent[type](surface(), { pointerId, clientX, clientY, pointerType: "touch", button: 0 })

function setup() {
    const handlers = { onTap: vi.fn(), onDoubleTap: vi.fn(), onPinchStart: vi.fn(), onPinch: vi.fn(), onPinchEnd: vi.fn() }
    render(<Surface {...handlers} />)
    vi.spyOn(surface(), "getBoundingClientRect").mockReturnValue({ x: 10, y: 20, left: 10, top: 20, right: 410, bottom: 820, width: 400, height: 800, toJSON: () => ({}) } as DOMRect)
    return handlers
}

describe("useCameraGestures", () => {
    let now = 1_000
    beforeEach(() => {
        now = 1_000
        vi.spyOn(Date, "now").mockImplementation(() => now)
    })
    afterEach(() => {
        cleanup()
        vi.restoreAllMocks()
    })

    it("toque dispara onTap na hora, com o ponto relativo à prévia e o tamanho dela", () => {
        const handlers = setup()
        fire("pointerDown", 1, 110, 220)
        expect(handlers.onTap).not.toHaveBeenCalled()
        fire("pointerUp", 1, 112, 221)
        expect(handlers.onTap).toHaveBeenCalledExactlyOnceWith({ x: 102, y: 201, width: 400, height: 800 })
    })

    it("arrastar mais que a folga ou segurar demais não é toque", () => {
        const handlers = setup()
        fire("pointerDown", 1, 110, 220)
        fire("pointerMove", 1, 140, 220)
        fire("pointerUp", 1, 140, 220)
        fire("pointerDown", 1, 110, 220)
        now += 600
        fire("pointerUp", 1, 110, 220)
        expect(handlers.onTap).not.toHaveBeenCalled()
    })

    it("pinça informa a escala relativa ao início e não vira toque", () => {
        const handlers = setup()
        fire("pointerDown", 1, 100, 400)
        fire("pointerDown", 2, 200, 400)
        expect(handlers.onPinchStart).toHaveBeenCalledTimes(1)
        fire("pointerMove", 2, 300, 400)
        expect(handlers.onPinch).toHaveBeenLastCalledWith(2)
        fire("pointerMove", 2, 150, 400)
        expect(handlers.onPinch).toHaveBeenLastCalledWith(0.5)
        fire("pointerUp", 2, 150, 400)
        expect(handlers.onPinchEnd).toHaveBeenCalledTimes(1)
        fire("pointerUp", 1, 100, 400)
        expect(handlers.onTap).not.toHaveBeenCalled()
        expect(handlers.onPinchEnd).toHaveBeenCalledTimes(1)
    })

    it("duplo toque dispara onDoubleTap uma vez, sem o segundo foco; longe ou devagar são dois toques", () => {
        const handlers = setup()
        fire("pointerDown", 1, 110, 220)
        fire("pointerUp", 1, 110, 220)
        now += 200
        fire("pointerDown", 1, 115, 225)
        fire("pointerUp", 1, 115, 225)
        expect(handlers.onTap).toHaveBeenCalledTimes(1)
        expect(handlers.onDoubleTap).toHaveBeenCalledTimes(1)

        now += 1_000
        fire("pointerDown", 1, 110, 220)
        fire("pointerUp", 1, 110, 220)
        now += 400
        fire("pointerDown", 1, 110, 220)
        fire("pointerUp", 1, 110, 220)
        now += 100
        fire("pointerDown", 1, 300, 600)
        fire("pointerUp", 1, 300, 600)
        expect(handlers.onTap).toHaveBeenCalledTimes(4)
        expect(handlers.onDoubleTap).toHaveBeenCalledTimes(1)
    })

    it("toque, pinça curta e toque no mesmo lugar: o último é toque, não duplo toque", () => {
        const handlers = setup()
        fire("pointerDown", 1, 110, 220)
        fire("pointerUp", 1, 110, 220)
        now += 50
        fire("pointerDown", 1, 100, 400)
        fire("pointerDown", 2, 200, 400)
        fire("pointerMove", 2, 220, 400)
        fire("pointerUp", 2, 220, 400)
        fire("pointerUp", 1, 100, 400)
        now += 50
        fire("pointerDown", 1, 112, 222)
        fire("pointerUp", 1, 112, 222)
        expect(handlers.onDoubleTap).not.toHaveBeenCalled()
        expect(handlers.onTap).toHaveBeenCalledTimes(2)
    })

    it("ponteiro cancelado não vira toque e encerra a pinça", () => {
        const handlers = setup()
        fire("pointerDown", 1, 100, 400)
        fire("pointerDown", 2, 200, 400)
        fire("pointerCancel", 2, 200, 400)
        expect(handlers.onPinchEnd).toHaveBeenCalledTimes(1)
        fire("pointerUp", 1, 100, 400)
        expect(handlers.onTap).not.toHaveBeenCalled()
    })
})
