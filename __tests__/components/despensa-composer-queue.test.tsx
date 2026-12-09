/**
 * @vitest-environment happy-dom
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { framerMotionMock } from "../helpers/framer-motion"
import { submissionDto } from "../helpers/despensa-api"

/**
 * Fila de fotos do envio presa ao rascunho em que começou: se ele é substituído (outra aba descartou e criou outro) ou o
 * servidor recusa (409), o que ainda não subiu é abandonado em vez de ir para o rascunho errado.
 */

const sent: (string | null)[] = []
const gates: (() => void)[] = []
const outcomes: ("ok" | "conflict" | "unavailable")[] = []
/** Rascunho que `POST /despensa/envio` devolve (obtém ou cria); `lostResponse` cria mas a resposta não chega. */
const draftId = { current: "A", lostResponse: false }
const drafts: string[] = []
/** GET do envio: segura a resposta até o teste liberar, devolvendo o valor da hora em que foi pedido. */
const getState = { value: null as string | null, hold: false, release: [] as (() => void)[] }

vi.mock("framer-motion", () => framerMotionMock())
vi.mock("@/lib/pusher/client", () => ({ isPusherClientAvailable: () => false, acquireChannel: vi.fn(), releaseChannel: vi.fn() }))
vi.mock("@/lib/api", async (original) => ({
    ...(await original<typeof import("@/lib/api")>()),
    api: {
        get: async (url: string) => {
            if (url !== "/despensa/envio") throw new Error(url)
            const value = getState.value
            if (getState.hold) await new Promise<void>((resolve) => getState.release.push(resolve))
            return { data: { success: true, data: value ? submissionDto({ id: value }) : null } }
        },
        post: async (url: string, body: FormData) => {
            if (url === "/despensa/envio") {
                drafts.push(draftId.current)
                if (draftId.lostResponse) throw Object.assign(new Error("rede"), { isAxiosError: true, response: { status: 502, data: { success: false, error: "Gateway" } } })
                return { data: { success: true, data: submissionDto({ id: draftId.current }) } }
            }
            if (url !== "/despensa/envio/fotos") throw new Error(url)
            sent.push((body.get("envioId") as string | null) ?? null)
            await new Promise<void>((resolve) => gates.push(resolve))
            const outcome = outcomes.shift()
            if (outcome === "unavailable") throw Object.assign(new Error("503"), { isAxiosError: true, response: { status: 503, data: { success: false, error: "Storage fora" } } })
            if (outcome === "conflict") throw Object.assign(new Error("409"), { isAxiosError: true, response: { status: 409, data: { success: false, error: "O envio mudou" } } })
            return { data: { success: true, data: submissionDto({ id: body.get("envioId") as string }) } }
        },
    },
}))

const { SubmissionComposer } = await import("@/features/despensa/components/SubmissionComposer")
const { pantryKeys, usePantrySubmission } = await import("@/features/despensa/hooks/usePantry")

/** A tela real: o envio mostrado vem da consulta do envio. */
function Harness() {
    const query = usePantrySubmission("u1")
    return <SubmissionComposer submission={query.data ?? null} available />
}

const client = () => new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
const files = () => [new File([new Uint8Array(4)], "1.jpg", { type: "image/jpeg" }), new File([new Uint8Array(4)], "2.jpg", { type: "image/jpeg" })]
const enqueue = () => fireEvent.change(screen.getAllByTestId("photo-picker-gallery")[1]!, { target: { files: files() } })

describe("fila de fotos do envio", () => {
    beforeEach(() => {
        sent.length = 0
        gates.length = 0
        outcomes.length = 0
        drafts.length = 0
        Object.assign(draftId, { current: "A", lostResponse: false })
        Object.assign(getState, { value: null, hold: false, release: [] })
    })
    afterEach(cleanup)

    it("rascunho substituído por outra aba: a foto ainda na fila não vai para o novo", async () => {
        const qc = client()
        const view = render(
            <QueryClientProvider client={qc}>
                <SubmissionComposer submission={submissionDto({ id: "A" })} available />
            </QueryClientProvider>,
        )
        // O upload em andamento ainda conclui em A; o que está na fila não pode ir para B.
        outcomes.push("ok")
        enqueue()
        await waitFor(() => expect(sent).toEqual(["A"]))
        // A outra aba descartou A e criou B; esta aba passa a mostrar B com o primeiro upload ainda em andamento.
        view.rerender(
            <QueryClientProvider client={qc}>
                <SubmissionComposer submission={submissionDto({ id: "B" })} available />
            </QueryClientProvider>,
        )
        gates.shift()!()
        await waitFor(() => expect(screen.queryByLabelText("Enviando")).toBeNull())
        expect(sent).toEqual(["A"])
    })

    it("o servidor recusa o rascunho (409): o resto da fila não sobe", async () => {
        render(
            <QueryClientProvider client={client()}>
                <SubmissionComposer submission={submissionDto({ id: "A" })} available />
            </QueryClientProvider>,
        )
        outcomes.push("conflict")
        enqueue()
        await waitFor(() => expect(sent).toEqual(["A"]))
        gates.shift()!()
        await waitFor(() => expect(screen.queryByLabelText("Enviando")).toBeNull())
        expect(sent).toEqual(["A"])
    })

    it("falha pontual (503) perde só aquela foto: as seguintes continuam no mesmo rascunho", async () => {
        render(
            <QueryClientProvider client={client()}>
                <SubmissionComposer submission={submissionDto({ id: "A" })} available />
            </QueryClientProvider>,
        )
        outcomes.push("unavailable", "ok")
        enqueue()
        await waitFor(() => expect(sent).toEqual(["A"]))
        gates.shift()!()
        await waitFor(() => expect(sent).toEqual(["A", "A"]))
        gates.shift()!()
        await waitFor(() => expect(screen.queryByLabelText("Enviando")).toBeNull())
    })

    it("sem rascunho, a fila obtém e prende o rascunho antes do primeiro upload; toda foto sai com ele", async () => {
        render(
            <QueryClientProvider client={client()}>
                <SubmissionComposer submission={null} available />
            </QueryClientProvider>,
        )
        outcomes.push("ok", "ok")
        enqueue()
        await waitFor(() => expect(sent).toEqual(["A"]))
        expect(drafts).toEqual(["A"])
        gates.shift()!()
        await waitFor(() => expect(sent).toEqual(["A", "A"]))
        gates.shift()!()
        await waitFor(() => expect(screen.queryByLabelText("Enviando")).toBeNull())
        expect(drafts).toEqual(["A"])
    })

    it("sem rascunho, o primeiro upload falha e outra aba troca A por B: a foto seguinte não vai para B", async () => {
        const qc = client()
        const view = render(
            <QueryClientProvider client={qc}>
                <SubmissionComposer submission={null} available />
            </QueryClientProvider>,
        )
        outcomes.push("unavailable", "ok")
        enqueue()
        await waitFor(() => expect(sent).toEqual(["A"]))
        // Enquanto o primeiro upload (preso a A) está pendente, outra aba descarta A e abre B.
        draftId.current = "B"
        view.rerender(
            <QueryClientProvider client={qc}>
                <SubmissionComposer submission={submissionDto({ id: "B" })} available />
            </QueryClientProvider>,
        )
        gates.shift()!()
        await waitFor(() => expect(screen.queryByLabelText("Enviando")).toBeNull())
        expect(sent).toEqual(["A"])
    })

    it("sem rascunho, falha no primeiro upload não solta a fila: a seguinte vai com o mesmo rascunho, nunca sem id", async () => {
        render(
            <QueryClientProvider client={client()}>
                <SubmissionComposer submission={null} available />
            </QueryClientProvider>,
        )
        outcomes.push("unavailable", "ok")
        enqueue()
        await waitFor(() => expect(sent).toEqual(["A"]))
        gates.shift()!()
        await waitFor(() => expect(sent).toEqual(["A", "A"]))
        gates.shift()!()
        await waitFor(() => expect(screen.queryByLabelText("Enviando")).toBeNull())
    })

    it("a abertura do rascunho cria A mas a resposta se perde e outra aba troca A por B: nenhuma foto vai para B", async () => {
        render(
            <QueryClientProvider client={client()}>
                <SubmissionComposer submission={null} available />
            </QueryClientProvider>,
        )
        draftId.lostResponse = true
        enqueue()
        await waitFor(() => expect(drafts).toEqual(["A"]))
        // Outra aba descarta A e abre B; se a fila repetisse o POST, receberia B.
        Object.assign(draftId, { current: "B", lostResponse: false })
        await waitFor(() => expect(screen.queryByLabelText("Enviando")).toBeNull())
        expect(drafts).toEqual(["A"])
        expect(sent).toEqual([])
    })

    it("uma consulta antiga que devolve null durante o primeiro upload não interrompe a fila em A", async () => {
        const qc = client()
        render(
            <QueryClientProvider client={qc}>
                <Harness />
            </QueryClientProvider>,
        )
        await waitFor(() => expect(qc.getQueryState(pantryKeys.submission)?.status).toBe("success"))
        // Uma reconsulta sai lendo "sem envio" e demora a voltar.
        getState.hold = true
        void qc.invalidateQueries({ queryKey: pantryKeys.submission })
        await waitFor(() => expect(getState.release).toHaveLength(1))
        getState.hold = false
        outcomes.push("ok", "ok")
        enqueue()
        await waitFor(() => expect(sent).toEqual(["A"]))
        // A resposta antiga (null) chega com o primeiro upload em andamento.
        getState.release.shift()!()
        await new Promise((resolve) => setTimeout(resolve, 0))
        expect(qc.getQueryData(pantryKeys.submission)).toMatchObject({ id: "A" })
        gates.shift()!()
        await waitFor(() => expect(sent).toEqual(["A", "A"]))
        gates.shift()!()
        await waitFor(() => expect(screen.queryByLabelText("Enviando")).toBeNull())
    })
})
