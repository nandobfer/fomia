import { describe, expect, it, vi } from "vitest"
import { submissionDto } from "../helpers/despensa-api"

vi.mock("@/lib/api", () => ({ api: {} }))

const { submissionFabState } = await import("@/features/despensa/components/SubmissionFab")
const { closeAfterRead } = await import("@/features/despensa/components/SubmissionComposer")

const base = { processing: false, hasContent: false, uploading: false, needsAttention: false }

describe("submissionFabState", () => {
    it("sem envio: sem indicador e o rótulo simples", () => {
        expect(submissionFabState(base)).toEqual({ indicator: null, label: "Adicionar à despensa" })
    })

    it("rascunho com conteúdo, fotos subindo, erro ou nenhum item: o ponto de envio em andamento", () => {
        for (const extra of [{ hasContent: true }, { uploading: true }, { needsAttention: true }]) {
            expect(submissionFabState({ ...base, ...extra })).toEqual({ indicator: "andamento", label: "Adicionar à despensa (envio em andamento)" })
        }
    })

    it("lendo vence o resto", () => {
        expect(submissionFabState({ processing: true, hasContent: true, uploading: true, needsAttention: true })).toEqual({ indicator: "lendo", label: "Adicionar à despensa (lendo o envio)" })
    })
})

describe("closeAfterRead", () => {
    it("lendo → envio sumiu (gravado direto) fecha", () => {
        expect(closeAfterRead({ processing: true }, { processing: false, submission: null })).toBe(true)
    })

    it("lendo → erro ou nenhum item (o envio continua) não fecha", () => {
        expect(closeAfterRead({ processing: true }, { processing: false, submission: submissionDto({ status: "erro" }) })).toBe(false)
        expect(closeAfterRead({ processing: true }, { processing: false, submission: submissionDto({ semItens: true }) })).toBe(false)
    })

    it("sem leitura antes (ex.: descartar) ou ainda lendo, nunca fecha", () => {
        expect(closeAfterRead({ processing: false }, { processing: false, submission: null })).toBe(false)
        expect(closeAfterRead({ processing: true }, { processing: true, submission: null })).toBe(false)
    })
})
