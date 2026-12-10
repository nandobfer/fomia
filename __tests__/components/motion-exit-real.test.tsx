/**
 * @vitest-environment happy-dom
 */
import { useState } from "react"
import { afterEach, describe, expect, it, vi } from "vitest"
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { MotionGlobalConfig } from "framer-motion"
import { pantryItem, reviewItem } from "../helpers/despensa-api"

/**
 * Saídas reais (sem dublê do framer e com a animação CSS do Radix simulada): o que está saindo continua na página só
 * para a animação, sem receber toque, e o que entra já age. Com `skipAnimations` (setup), o `AnimatePresence` ainda
 * mantém quem sai até o próximo quadro: o teste olha logo depois da troca. O happy-dom não roda CSS: a saída do Radix
 * é segurada por uma `animation-name` no estado fechado e encerrada com `animationend`.
 */
const { PresenceSwap } = await import("@/components/motion/PresenceSwap")
const { PantryGroup } = await import("@/features/despensa/components/PantryGroup")
const { Accordion } = await import("@/components/ui/accordion")
const { ReviewItemSheet } = await import("@/features/despensa/components/ReviewItemSheet")
const { ResponsivePanel } = await import("@/components/ui/responsive-panel")
const { SELECT_CONTENT_CLASS, Select, SelectContent, SelectItem, SelectTrigger, SelectValue } = await import("@/components/ui/select")

let style: HTMLStyleElement | null = null
/**
 * Como o `tw-animate-css`: só quem tem `animate-out` anima no estado fechado, e o Radix (Presence) mantém o nó montado
 * até o `animationend`.
 */
const holdRadixExit = () => {
    style = document.createElement("style")
    style.textContent = `[data-state="closed"][class*="animate-out"] { animation-name: exit; animation-duration: 1s; }`
    document.head.appendChild(style)
}
const finishRadixExit = (node: Element) => {
    const event = new Event("animationend", { bubbles: true })
    Object.defineProperty(event, "animationName", { value: "exit" })
    act(() => {
        node.dispatchEvent(event)
    })
}

describe("saídas reais", () => {
    afterEach(() => {
        MotionGlobalConfig.skipAnimations = true
        cleanup()
        style?.remove()
        style = null
    })

    it("PresenceSwap: a etapa nova já age enquanto a antiga sai (inert, sem toques)", async () => {
        // Animações reais só aqui: com `skipAnimations`, o modo `wait` também montaria a nova na hora e o teste não
        // distinguiria os modos. No fim, espera a saída e a entrada terminarem (desmontar no meio gera AbortError).
        MotionGlobalConfig.skipAnimations = false
        const onNew = vi.fn()
        const { rerender } = render(
            <PresenceSwap swapKey="antiga" testId="antiga">
                <button type="button">Antiga</button>
            </PresenceSwap>,
        )
        rerender(
            <PresenceSwap swapKey="nova" testId="nova">
                <button type="button" onClick={onNew}>
                    Nova
                </button>
            </PresenceSwap>,
        )
        // A antiga ainda está na página (saindo) e a nova já foi montada e responde ao primeiro toque.
        const old = screen.getByText("Antiga").parentElement!
        expect(old.hasAttribute("inert")).toBe(true)
        expect(old.className).toContain("pointer-events-none")
        const fresh = screen.getByRole("button", { name: "Nova" })
        expect(fresh.closest("[inert]")).toBeNull()
        fireEvent.click(fresh)
        expect(onNew).toHaveBeenCalledTimes(1)
        await waitFor(() => expect(screen.queryByText("Antiga")).toBeNull())
        await new Promise((resolve) => setTimeout(resolve, 400))
    })

    it("linha que saiu do resultado continua só para a animação: desativada, inert e sem abrir o painel", async () => {
        const arroz = pantryItem({ id: "a", nome: "Arroz", categorias: ["Grãos"] })
        const feijao = pantryItem({ id: "f", nome: "Feijão", categorias: ["Grãos"] })
        const onOpenItem = vi.fn()
        const group = (items: typeof arroz[]) => (
            <Accordion type="multiple" value={["graos"]}>
                <PantryGroup group={{ key: "graos", label: "Grãos", items }} onOpenItem={onOpenItem} />
            </Accordion>
        )
        const { rerender } = render(group([arroz, feijao]))
        rerender(group([feijao]))
        const leaving = screen.getByRole("button", { name: "Abrir Arroz", hidden: true }) as HTMLButtonElement
        expect(leaving.disabled).toBe(true)
        expect(leaving.closest("li")!.hasAttribute("inert")).toBe(true)
        expect(leaving.closest("li")!.className).toContain("pointer-events-none")
        fireEvent.click(leaving)
        expect(onOpenItem).not.toHaveBeenCalled()
        const staying = screen.getByRole("button", { name: "Abrir Feijão" }) as HTMLButtonElement
        expect(staying.disabled).toBe(false)
        fireEvent.click(staying)
        expect(onOpenItem).toHaveBeenCalledWith(feijao, staying)
        await waitFor(() => expect(screen.queryByRole("button", { name: "Abrir Arroz", hidden: true })).toBeNull())
    })

    it("editor da conferência: título e campos continuam durante a saída; o foco volta no fim", async () => {
        holdRadixExit()
        const opener = document.createElement("button")
        document.body.appendChild(opener)
        function Host() {
            const [item, setItem] = useState<ReturnType<typeof reviewItem> | null>(reviewItem({ nome: "Arroz" }))
            return (
                <>
                    <button type="button" onClick={() => setItem(null)}>
                        fechar por fora
                    </button>
                    <ReviewItemSheet item={item} photos={[]} mergeTarget={null} categorySuggestions={[]} onChange={() => undefined} onRemove={() => undefined} onClose={() => setItem(null)} returnFocus={() => opener} />
                </>
            )
        }
        render(<Host />)
        const dialog = await screen.findByRole("dialog", { name: "Arroz" })
        fireEvent.click(screen.getByRole("button", { name: "Concluir" }))
        // Fechando: o painel continua montado com o mesmo título e os campos (só para a animação).
        expect(dialog.getAttribute("data-state")).toBe("closed")
        expect(dialog.isConnected).toBe(true)
        expect(dialog.textContent).toContain("Arroz")
        expect((screen.getByLabelText("Nome") as HTMLInputElement).value).toBe("Arroz")
        expect((screen.getByLabelText("Nome") as HTMLInputElement).disabled).toBe(true)
        finishRadixExit(dialog)
        await waitFor(() => expect(dialog.isConnected).toBe(false))
        await waitFor(() => expect(document.activeElement).toBe(opener))
        opener.remove()
    })

    it("Select: escolher uma opção fecha na hora e solta a trava de toques (o próximo campo já age)", async () => {
        holdRadixExit()
        expect(SELECT_CONTENT_CLASS).toContain("data-[state=open]:animate-in")
        expect(SELECT_CONTENT_CLASS).not.toContain("animate-out")
        const onNext = vi.fn()
        render(
            <>
                <Select defaultOpen defaultValue="pacote">
                    <SelectTrigger aria-label="Tipo">
                        <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                        <SelectItem value="pacote">Pacote</SelectItem>
                        <SelectItem value="caixa">Caixa</SelectItem>
                    </SelectContent>
                </Select>
                <button type="button" onClick={onNext}>
                    Próximo
                </button>
            </>,
        )
        const listbox = await screen.findByRole("listbox")
        expect(document.body.style.pointerEvents).toBe("none")
        const option = screen.getByRole("option", { name: "Caixa" })
        fireEvent.pointerUp(option, { pointerType: "mouse", button: 0 })
        fireEvent.click(option)
        await waitFor(() => expect(listbox.isConnected).toBe(false))
        expect(document.body.style.pointerEvents).not.toBe("none")
        fireEvent.click(screen.getByRole("button", { name: "Próximo" }))
        expect(onNext).toHaveBeenCalledTimes(1)
    })

    it("painel fechando: overlay e painel não interceptam o toque e a página volta a receber toques", async () => {
        holdRadixExit()
        function Host() {
            const [open, setOpen] = useState(true)
            return (
                <ResponsivePanel open={open} onOpenChange={setOpen} title="Arroz">
                    Conteúdo
                </ResponsivePanel>
            )
        }
        render(<Host />)
        const dialog = await screen.findByRole("dialog", { name: "Arroz" })
        expect(document.body.style.pointerEvents).toBe("none")
        fireEvent.keyDown(dialog, { key: "Escape" })
        await waitFor(() => expect(dialog.getAttribute("data-state")).toBe("closed"))
        const overlay = document.querySelector("[data-state='closed'].fixed.inset-0") as HTMLElement
        expect(overlay).toBeTruthy()
        // O estilo efetivo (inline) vence o `pointer-events: auto` que o Radix põe no overlay.
        expect(overlay.style.pointerEvents).toBe("none")
        expect(dialog.style.pointerEvents).toBe("none")
        expect(document.body.style.pointerEvents).not.toBe("none")
        finishRadixExit(dialog)
        finishRadixExit(overlay)
        await waitFor(() => expect(dialog.isConnected).toBe(false))
    })
})
