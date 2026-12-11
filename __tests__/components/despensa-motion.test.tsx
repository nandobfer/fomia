/**
 * @vitest-environment happy-dom
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { framerMotionMock, motionPropsOf } from "../helpers/framer-motion"
import { fakeApi, fakeApiState, pantryItem, resetFakeApi, submissionDto, withQuery } from "../helpers/despensa-api"

/**
 * Movimento da Minha despensa conferido pelas props que chegam ao nó animado (o dublê grava em `data-motion`):
 * etapas com `tabSwap`, estados com `fadeUp`, itens com `listItem`, grupos com `collapse`, chips com `popIn` e textos
 * que trocam com `textSwap`. Com movimento reduzido, as trocas acontecem na hora.
 */
const motion = vi.hoisted(() => ({ reduced: false }))
vi.mock("framer-motion", () => framerMotionMock({ reducedMotion: () => motion.reduced, recordProps: true }))
vi.mock("@/lib/api", async (original) => ({ ...(await original<typeof import("@/lib/api")>()), api: fakeApi }))
vi.mock("@/lib/pusher/client", () => ({ isPusherClientAvailable: () => false, acquireChannel: vi.fn(), releaseChannel: vi.fn() }))

const { MinhaDespensaScreen } = await import("@/features/despensa/components/MinhaDespensaScreen")
const { collapse, fadeUp, listItem, popIn, tabSwap, textSwap } = await import("@/components/motion/presets")

const json = (value: unknown) => JSON.parse(JSON.stringify(value)) as unknown
const renderScreen = () => render(withQuery(<MinhaDespensaScreen userId="u1" />))

describe("movimento da Minha despensa", () => {
    beforeEach(() => {
        resetFakeApi()
        motion.reduced = false
        fakeApiState.items = [pantryItem({ id: "a", nome: "Arroz", quantidade: 2, embalagem: "pacote", conteudoValor: 5, conteudoUnidade: "kg", categorias: ["Grãos"] })]
        fakeApiState.categories = ["Grãos"]
    })
    afterEach(cleanup)

    it("etapa da lista: tabSwap; estados com fadeUp; grupos com collapse; itens com listItem; chips com popIn; textos com textSwap", async () => {
        renderScreen()
        const row = await screen.findByRole("button", { name: "Abrir Arroz" })
        expect(motionPropsOf(screen.getByTestId("step-list"))).toMatchObject({ variants: json(tabSwap), initial: "hidden", animate: "visible", exit: "exit" })
        expect(motionPropsOf(screen.getByTestId("pantry-results").parentElement!)).toMatchObject({ variants: json(fadeUp), exit: "exit" })
        const li = row.closest("li")!
        expect(motionPropsOf(li)).toEqual({ variants: json(listItem), initial: "hidden", animate: "visible", exit: "exit" })
        const groupPane = row.closest("[data-motion*='height']")!
        expect(motionPropsOf(groupPane)).toMatchObject({ variants: json(collapse), exit: "exit" })
        expect(motionPropsOf(screen.getByRole("button", { name: "Grãos", pressed: false }))).toMatchObject({ variants: json(popIn), exit: "exit" })
        expect(motionPropsOf(screen.getByText("2 pacotes de 5 kg"))).toEqual({ variants: json(textSwap), initial: "hidden", animate: "visible" })
        expect(motionPropsOf(screen.getByText("1 item"))).toMatchObject({ variants: json(textSwap) })
    })

    it("envio: expandir abre a altura (`collapse`); fechar o modal sem conteúdo recolhe; com movimento reduzido, troca na hora; o FAB entra com popIn", async () => {
        renderScreen()
        const fab = await screen.findByTestId("submission-fab")
        expect(motionPropsOf(fab.parentElement!)).toMatchObject({ variants: json(popIn), initial: "hidden", animate: "visible" })
        fireEvent.click(fab)
        fireEvent.focus(await screen.findByLabelText("O que você comprou?"))
        const expanded = await screen.findByTestId("composer-expanded")
        expect(motionPropsOf(expanded)).toMatchObject({ variants: json(collapse), initial: "hidden", animate: "visible", exit: "exit" })
        fireEvent.click(screen.getByRole("button", { name: "Fechar" }))
        await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
        fireEvent.click(screen.getByTestId("submission-fab"))
        expect(await screen.findByRole("button", { name: "Enviar nota" })).toBeTruthy()
        expect(screen.queryByTestId("composer-expanded")).toBeNull()
        cleanup()

        motion.reduced = true
        renderScreen()
        fireEvent.click(await screen.findByTestId("submission-fab"))
        fireEvent.focus(await screen.findByLabelText("O que você comprou?"))
        expect(motionPropsOf(await screen.findByTestId("composer-expanded"))).toEqual({ initial: false })
    })

    it("etapa da conferência: tabSwap na coluna que preenche a altura", async () => {
        fakeApiState.submission = submissionDto({ status: "conferencia", propostas: [] })
        renderScreen()
        await screen.findByText("Conferência")
        const step = screen.getByTestId("step-review")
        expect(motionPropsOf(step)).toMatchObject({ variants: json(tabSwap), exit: "exit" })
        expect(step.hasAttribute("inert")).toBe(false)
    })

    it("com movimento reduzido, etapas e estados trocam na hora (sem animate, exit nem transition)", async () => {
        motion.reduced = true
        renderScreen()
        await screen.findByRole("button", { name: "Abrir Arroz" })
        expect(motionPropsOf(screen.getByTestId("step-list"))).toEqual({ initial: false })
        expect(motionPropsOf(screen.getByTestId("pantry-results").parentElement!)).toEqual({ initial: false })
        expect(motionPropsOf(screen.getByText("1 item"))).toEqual({ initial: false })
    })
})
