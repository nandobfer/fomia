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

vi.mock("framer-motion", () => framerMotionMock())
vi.mock("@/lib/api", async (original) => ({
    ...(await original<typeof import("@/lib/api")>()),
    api: {
        post: async (url: string, body: FormData) => {
            if (url !== "/despensa/envio/fotos") throw new Error(url)
            sent.push((body.get("envioId") as string | null) ?? null)
            await new Promise<void>((resolve) => gates.push(resolve))
            const outcome = outcomes.shift()
            if (outcome === "unavailable") throw Object.assign(new Error("503"), { isAxiosError: true, response: { status: 503, data: { success: false, error: "Storage fora" } } })
            if (outcome === "conflict") throw Object.assign(new Error("409"), { isAxiosError: true, response: { status: 409, data: { success: false, error: "O envio mudou" } } })
            return { data: { success: true, data: submissionDto({ id: "A" }) } }
        },
    },
}))

const { SubmissionComposer } = await import("@/features/despensa/components/SubmissionComposer")

const client = () => new QueryClient({ defaultOptions: { mutations: { retry: false } } })
const files = () => [new File([new Uint8Array(4)], "1.jpg", { type: "image/jpeg" }), new File([new Uint8Array(4)], "2.jpg", { type: "image/jpeg" })]
const enqueue = () => fireEvent.change(screen.getAllByTestId("photo-picker-gallery")[1]!, { target: { files: files() } })

describe("fila de fotos do envio", () => {
    beforeEach(() => {
        sent.length = 0
        gates.length = 0
        outcomes.length = 0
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

    it("sem rascunho, o primeiro upload cria e o resto da fila vai para ele", async () => {
        render(
            <QueryClientProvider client={client()}>
                <SubmissionComposer submission={null} available />
            </QueryClientProvider>,
        )
        outcomes.push("ok", "ok")
        enqueue()
        await waitFor(() => expect(sent).toEqual([null]))
        gates.shift()!()
        await waitFor(() => expect(sent).toEqual([null, "A"]))
        gates.shift()!()
        await waitFor(() => expect(screen.queryByLabelText("Enviando")).toBeNull())
    })
})
