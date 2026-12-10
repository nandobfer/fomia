/**
 * @vitest-environment happy-dom
 */
import React from "react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { cleanup, fireEvent, render, screen } from "@testing-library/react"

/**
 * Helpers de movimento da despensa (`Collapse`, `PresenceSwap`, `TextSwap`, `AnimatedDetails`, `useShake`/`usePulse`).
 * O dublê do framer devolve as props de animação no DOM (`data-motion`) e deixa a preferência de movimento reduzido
 * controlável: cada ramo é conferido pelas props do nó animado, não só pela presença do elemento.
 */
const motionState = vi.hoisted(() => ({ reduced: false, present: true, presence: [] as Record<string, unknown>[], animate: vi.fn(), onAnimationComplete: null as ((definition: string) => void) | null }))

vi.mock("framer-motion", () => {
    const MOTION_PROPS = ["initial", "animate", "exit", "variants", "transition", "layout"]
    const cache: Record<string, React.FC<Record<string, unknown>>> = {}
    const passthrough = (tag: string) =>
        function Motion({ children, ...props }: Record<string, unknown> & { children?: React.ReactNode }) {
            const motionProps = Object.fromEntries(Object.entries(props).filter(([key]) => MOTION_PROPS.includes(key)))
            const domProps = Object.fromEntries(Object.entries(props).filter(([key]) => !MOTION_PROPS.includes(key) && key !== "onAnimationComplete"))
            if (typeof props.onAnimationComplete === "function") motionState.onAnimationComplete = props.onAnimationComplete as (definition: string) => void
            return React.createElement(tag, { ...domProps, "data-motion": JSON.stringify(motionProps) }, children)
        }
    return {
        AnimatePresence: ({ children, ...props }: { children: React.ReactNode }) => {
            motionState.presence.push(props)
            return <>{children}</>
        },
        motion: new Proxy({}, { get: (_, tag: string) => (cache[tag] ??= passthrough(tag)) }),
        useReducedMotion: () => motionState.reduced,
        useIsPresent: () => motionState.present,
        useAnimate: () => [{ current: document.createElement("div") }, motionState.animate],
    }
})

const { collapse, fadeUp, pulse, shakeOnError, tabSwap, textSwap } = await import("@/components/motion/presets")
const { Collapse } = await import("@/components/motion/Collapse")
const { PresenceSwap, TextSwap } = await import("@/components/motion/PresenceSwap")
const { AnimatedDetails } = await import("@/components/motion/AnimatedDetails")
const { usePulse, useShake } = await import("@/components/motion/useShake")

const motionOf = (element: Element) => JSON.parse(element.getAttribute("data-motion") ?? "{}") as Record<string, unknown>
const json = (value: unknown) => JSON.parse(JSON.stringify(value)) as unknown

function Feedback() {
    const [shakeRef, shake] = useShake()
    const [pulseRef, trigger] = usePulse()
    return (
        <div>
            <div ref={shakeRef} />
            <div ref={pulseRef} />
            <button type="button" onClick={shake}>
                tremer
            </button>
            <button type="button" onClick={trigger}>
                pulsar
            </button>
        </div>
    )
}

describe("helpers de movimento", () => {
    beforeEach(() => {
        motionState.reduced = false
        motionState.present = true
        motionState.presence = []
        motionState.animate.mockReset()
    })
    afterEach(cleanup)

    it("Collapse: sem movimento reduzido abre/fecha a altura (preset `collapse`), sem animar na montagem", () => {
        render(
            <Collapse show>
                <p>Aviso</p>
            </Collapse>,
        )
        const node = screen.getByText("Aviso").parentElement!
        expect(motionOf(node)).toEqual({ variants: json(collapse), initial: "hidden", animate: "visible", exit: "exit" })
        expect(motionState.presence.at(-1)).toMatchObject({ initial: false })
    })

    it("Collapse: com movimento reduzido aparece na hora (initial false, sem animate/exit/transition)", () => {
        motionState.reduced = true
        render(
            <Collapse show>
                <p>Aviso</p>
            </Collapse>,
        )
        expect(motionOf(screen.getByText("Aviso").parentElement!)).toEqual({ initial: false })
    })

    it("Collapse: escondido não renderiza; `as=span` vira bloco dentro de conteúdo de frase", () => {
        const { rerender } = render(
            <Collapse show={false}>
                <p>Aviso</p>
            </Collapse>,
        )
        expect(screen.queryByText("Aviso")).toBeNull()
        rerender(
            <Collapse show as="span">
                <span>Aviso</span>
            </Collapse>,
        )
        const node = screen.getByText("Aviso").parentElement!
        expect(node.tagName).toBe("SPAN")
        expect(node.className).toContain("block")
    })

    it("PresenceSwap: troca com `fadeUp` (ou `tabSwap`) em modo popLayout; a saída fica inert e sem toques", () => {
        const { rerender } = render(<PresenceSwap swapKey="a" testId="pane">conteúdo</PresenceSwap>)
        expect(motionOf(screen.getByTestId("pane"))).toEqual({ variants: json(fadeUp), initial: "hidden", animate: "visible", exit: "exit" })
        expect(motionState.presence.at(-1)).toMatchObject({ mode: "popLayout", initial: false })
        expect(screen.getByTestId("pane").hasAttribute("inert")).toBe(false)

        motionState.present = false
        rerender(
            <PresenceSwap swapKey="a" testId="pane" variants={tabSwap}>
                conteúdo
            </PresenceSwap>,
        )
        const pane = screen.getByTestId("pane")
        expect(motionOf(pane).variants).toEqual(json(tabSwap))
        expect(pane.hasAttribute("inert")).toBe(true)
        expect(pane.className).toContain("pointer-events-none")
    })

    it("PresenceSwap: com movimento reduzido troca na hora (sem AnimatePresence, animate, exit nem transition)", () => {
        motionState.reduced = true
        render(<PresenceSwap swapKey="a" testId="pane">conteúdo</PresenceSwap>)
        expect(motionOf(screen.getByTestId("pane"))).toEqual({ initial: false })
        expect(motionState.presence).toHaveLength(0)
    })

    it("TextSwap: o valor novo entra com `textSwap` e sem saída; com movimento reduzido, troca na hora", () => {
        const { unmount } = render(<TextSwap value="2 itens" />)
        expect(motionOf(screen.getByText("2 itens"))).toEqual({ variants: json(textSwap), initial: "hidden", animate: "visible" })
        expect(json(textSwap)).not.toHaveProperty("exit")
        unmount()
        motionState.reduced = true
        render(<TextSwap value="3 itens" />)
        expect(motionOf(screen.getByText("3 itens"))).toEqual({ initial: false })
    })

    it("AnimatedDetails: abre crescendo; fechar adia o fechamento nativo até o conteúdo encolher", () => {
        const { container } = render(<AnimatedDetails summary="Informações nutricionais">Tabela</AnimatedDetails>)
        expect(motionOf(screen.getByText("Tabela"))).toEqual({ variants: json(collapse), initial: false, animate: "hidden" })
        const details = container.querySelector("details")!
        details.open = true
        fireEvent(details, new Event("toggle"))
        expect(motionOf(screen.getByText("Tabela")).animate).toBe("visible")

        // Fechar pelo summary (clique, Enter ou Espaço): o nativo é adiado e o conteúdo encolhe ainda visível.
        const summary = screen.getByText("Informações nutricionais")
        expect(screen.getByText("Tabela").hasAttribute("inert")).toBe(false)
        expect(fireEvent.click(summary)).toBe(false)
        expect(details.open).toBe(true)
        expect(motionOf(screen.getByText("Tabela")).animate).toBe("hidden")
        // Encolhendo: fora da ordem de foco e da interação desde o início (Tab segue para depois da seção).
        expect(screen.getByText("Tabela").hasAttribute("inert")).toBe(true)
        motionState.onAnimationComplete!("hidden")
        expect(details.open).toBe(false)
    })

    it("AnimatedDetails: novo toque durante a saída cancela o fechamento", () => {
        const { container } = render(<AnimatedDetails summary="Informações nutricionais">Tabela</AnimatedDetails>)
        const details = container.querySelector("details")!
        details.open = true
        fireEvent(details, new Event("toggle"))
        const summary = screen.getByText("Informações nutricionais")
        fireEvent.click(summary)
        expect(fireEvent.click(summary)).toBe(false)
        expect(motionOf(screen.getByText("Tabela")).animate).toBe("visible")
        expect(screen.getByText("Tabela").hasAttribute("inert")).toBe(false)
        motionState.onAnimationComplete!("visible")
        expect(details.open).toBe(true)
    })

    it("AnimatedDetails: com movimento reduzido não intercepta o fechamento nem anima", () => {
        motionState.reduced = true
        const { container } = render(<AnimatedDetails summary="Informações nutricionais">Tabela</AnimatedDetails>)
        expect(motionOf(screen.getByText("Tabela"))).toEqual({ initial: false })
        const details = container.querySelector("details")!
        details.open = true
        fireEvent(details, new Event("toggle"))
        expect(fireEvent.click(screen.getByText("Informações nutricionais"))).toBe(true)
    })

    it("useShake e usePulse animam o elemento; com movimento reduzido não fazem nada", () => {
        const { unmount } = render(<Feedback />)
        fireEvent.click(screen.getByRole("button", { name: "tremer" }))
        expect(motionState.animate).toHaveBeenLastCalledWith(expect.any(HTMLElement), { x: shakeOnError.x }, shakeOnError.transition)
        fireEvent.click(screen.getByRole("button", { name: "pulsar" }))
        expect(motionState.animate).toHaveBeenLastCalledWith(expect.any(HTMLElement), { scale: pulse.scale }, pulse.transition)
        unmount()

        motionState.reduced = true
        motionState.animate.mockReset()
        render(<Feedback />)
        fireEvent.click(screen.getByRole("button", { name: "tremer" }))
        fireEvent.click(screen.getByRole("button", { name: "pulsar" }))
        expect(motionState.animate).not.toHaveBeenCalled()
    })
})
