/**
 * @vitest-environment happy-dom
 */
import { afterEach, describe, expect, it, vi } from "vitest"
import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { framerMotionMock } from "../helpers/framer-motion"

vi.mock("framer-motion", () => framerMotionMock())

const { PhotoPicker } = await import("@/components/ui/photo-picker")

const MIME = ["image/jpeg", "image/png", "image/webp", "image/heic", "image/heif"]
const file = (name: string, type: string, size = 10) => new File([new Uint8Array(size)], name, { type })

function setup(photos: { id: string; name: string; previewUrl: string | null; uploading?: boolean }[] = []) {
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
