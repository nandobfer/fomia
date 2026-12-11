/**
 * @vitest-environment happy-dom
 */
import { afterEach, describe, expect, it, vi } from "vitest"
import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { framerMotionMock } from "../helpers/framer-motion"

vi.mock("framer-motion", () => framerMotionMock())

const { PhotoPicker, usePhotoInputs, uploadPercent } = await import("@/components/ui/photo-picker")

/** Atalho fora do `PhotoPicker` (ex.: menu Galeria/Câmera do envio fechado) usando o mesmo hook. */
function Shortcut({ onAdd, onReject, multiple }: { onAdd: (files: File[]) => void; onReject: (file: File, reason: "type" | "size") => void; multiple?: boolean }) {
    const { openGallery, inputs } = usePhotoInputs({ label: "Nota fiscal", mimeTypes: MIME, maxBytes: 100, onAdd, onReject, multiple })
    return (
        <>
            <button type="button" onClick={openGallery}>
                Abrir
            </button>
            {inputs}
        </>
    )
}

const MIME = ["image/jpeg", "image/png", "image/webp", "image/heic", "image/heif"]
const file = (name: string, type: string, size = 10) => new File([new Uint8Array(size)], name, { type })

function setup(photos: { id: string; name: string; previewUrl: string | null; uploading?: boolean; progress?: number }[] = []) {
    const onAdd = vi.fn()
    const onReject = vi.fn()
    const onRemove = vi.fn()
    render(<PhotoPicker label="Embalagens" mimeTypes={MIME} maxBytes={100} photos={photos} onAdd={onAdd} onReject={onReject} onRemove={onRemove} />)
    return { onAdd, onReject, onRemove }
}

describe("PhotoPicker", () => {
    afterEach(cleanup)

    it("tem Galeria (vários arquivos) e Câmera (foto na hora)", () => {
        setup()
        expect(screen.getByRole("button", { name: /Galeria/ })).toBeTruthy()
        expect(screen.getByRole("button", { name: /Câmera/ })).toBeTruthy()
        const gallery = screen.getByTestId("photo-picker-gallery") as HTMLInputElement
        const camera = screen.getByTestId("photo-picker-camera") as HTMLInputElement
        expect(gallery.multiple).toBe(true)
        expect(camera.getAttribute("capture")).toBe("environment")
    })

    it("a Câmera abre o input nativo do aparelho (traseira), sem câmera própria nem getUserMedia", () => {
        const getUserMedia = vi.fn()
        Object.defineProperty(navigator, "mediaDevices", { configurable: true, value: { getUserMedia } })
        setup()
        const camera = screen.getByTestId("photo-picker-camera") as HTMLInputElement
        const click = vi.spyOn(camera, "click")
        fireEvent.click(screen.getByRole("button", { name: /Câmera/ }))
        expect(click).toHaveBeenCalledTimes(1)
        expect(getUserMedia).not.toHaveBeenCalled()
        expect(screen.queryByRole("dialog")).toBeNull()
    })

    it("entrega as aceitas (HEIC sem tipo pela extensão) e recusa tipo e tamanho", () => {
        const { onAdd, onReject } = setup()
        const gallery = screen.getByTestId("photo-picker-gallery")
        fireEvent.change(gallery, { target: { files: [file("a.jpg", "image/jpeg"), file("b.HEIC", ""), file("c.gif", "image/gif"), file("d.png", "image/png", 101)] } })
        const accepted = onAdd.mock.calls[0]![0] as File[]
        expect(accepted.map((item) => [item.name, item.type])).toEqual([
            ["a.jpg", "image/jpeg"],
            ["b.HEIC", "image/heic"],
        ])
        expect(onReject.mock.calls.map((call) => [(call[0] as File).name, call[1]])).toEqual([
            ["c.gif", "type"],
            ["d.png", "size"],
        ])
    })

    it("o atalho com usePhotoInputs faz a mesma triagem e dá os mesmos nomes aos inputs", () => {
        const onAdd = vi.fn()
        const onReject = vi.fn()
        render(<Shortcut onAdd={onAdd} onReject={onReject} />)
        const gallery = screen.getByTestId("photo-picker-gallery") as HTMLInputElement
        expect(gallery.getAttribute("aria-label")).toBe("Nota fiscal: Galeria")
        const click = vi.spyOn(gallery, "click")
        fireEvent.click(screen.getByRole("button", { name: "Abrir" }))
        expect(click).toHaveBeenCalled()
        fireEvent.change(gallery, { target: { files: [file("a.jpg", "image/jpeg"), file("c.gif", "image/gif")] } })
        expect((onAdd.mock.calls[0]![0] as File[]).map((item) => item.name)).toEqual(["a.jpg"])
        expect(onReject.mock.calls.map((call) => call[1])).toEqual(["type"])
    })

    it("usePhotoInputs com multiple: false deixa a Galeria com um arquivo só; sem a opção, continua com vários", () => {
        render(<Shortcut onAdd={vi.fn()} onReject={vi.fn()} multiple={false} />)
        expect((screen.getByTestId("photo-picker-gallery") as HTMLInputElement).multiple).toBe(false)
        cleanup()
        render(<Shortcut onAdd={vi.fn()} onReject={vi.fn()} />)
        expect((screen.getByTestId("photo-picker-gallery") as HTMLInputElement).multiple).toBe(true)
    })

    it("mostra o percentual da foto subindo (e o giro sem fração)", () => {
        setup([
            { id: "1", name: "a.jpg", previewUrl: null, uploading: true, progress: 0.456 },
            { id: "2", name: "b.jpg", previewUrl: null, uploading: true },
        ])
        expect(screen.getByRole("status", { name: "Enviando 46%" }).textContent).toBe("46%")
        expect(screen.getByLabelText("Enviando")).toBeTruthy()
        expect([uploadPercent(-1), uploadPercent(2)]).toEqual([0, 100])
    })

    it("botões com 44 px no celular", () => {
        setup([{ id: "1", name: "a.jpg", previewUrl: null }])
        expect(screen.getByRole("button", { name: /Galeria/ }).className).toContain("h-11")
        expect(screen.getByRole("button", { name: /Câmera/ }).className).toContain("h-11")
        expect(screen.getByRole("button", { name: "Remover a.jpg" }).className).toContain("h-11 w-11")
    })

    it("a câmera também entrega a foto", () => {
        const { onAdd } = setup()
        fireEvent.change(screen.getByTestId("photo-picker-camera"), { target: { files: [file("foto.jpg", "image/jpeg")] } })
        expect(onAdd).toHaveBeenCalledTimes(1)
    })

    it("mostra as miniaturas, o nome do HEIC e remove", () => {
        const { onRemove } = setup([
            { id: "1", name: "frente.jpg", previewUrl: "/x.jpg" },
            { id: "2", name: "verso.heic", previewUrl: null },
            { id: "3", name: "subindo.jpg", previewUrl: null, uploading: true },
        ])
        expect(screen.getByAltText("frente.jpg")).toBeTruthy()
        expect(screen.getByText("verso.heic")).toBeTruthy()
        expect(screen.queryByRole("button", { name: "Remover subindo.jpg" })).toBeNull()
        fireEvent.click(screen.getByRole("button", { name: "Remover verso.heic" }))
        expect(onRemove).toHaveBeenCalledWith("2")
    })
})
