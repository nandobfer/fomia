import { createHash } from "node:crypto"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import { ZXING_WASM_SHA256 } from "barcode-detector/ponyfill"
import { scannedCode, typedCode } from "@/features/despensa/scanner/codes"
import { createScanGate } from "@/features/despensa/scanner/scan-gate"
import { unknownScanFlow, unknownScanStep } from "@/features/despensa/scanner/flow"
import { ZXING_WASM_PATH } from "@/features/despensa/scanner/detector"
import { barcodeSchema } from "@/features/despensa/schemas"
import type { PantrySubmissionDto } from "@/features/despensa/types"

/** Funções puras do escaneador: códigos lidos e digitados, bloqueio de repetição, situação do envio e o `.wasm`. */

const submission = (overrides: Partial<PantrySubmissionDto> = {}): PantrySubmissionDto => ({ id: "s1", revisao: 0, status: "rascunho", texto: "", fotos: [], propostas: [], semItens: false, erro: null, escaneado: null, ...overrides })

describe("códigos do escaneador", () => {
    it("lido pela câmera: normalizado, Code-128 com letras aceito, mais de 40 caracteres recusado", () => {
        expect(scannedCode(" 789-1000 100103 ")).toBe("7891000100103")
        expect(scannedCode("ABC-123")).toBe("ABC123")
        expect(scannedCode("1".repeat(40))).toBe("1".repeat(40))
        expect(scannedCode("1".repeat(41))).toBeNull()
        expect(scannedCode("---")).toBeNull()
    })

    it("digitado: só dígitos, de 8 a 14", () => {
        expect(typedCode("7891000100103")).toBe("7891000100103")
        expect(typedCode("7891 0001-00103")).toBeNull()
        expect(typedCode("12345678")).toBe("12345678")
        expect(typedCode("12345678901234")).toBe("12345678901234")
        expect(typedCode("1234567")).toBeNull()
        expect(typedCode("123456789012345")).toBeNull()
        expect(typedCode("ABC12345")).toBeNull()
    })

    it("o schema do servidor normaliza e recusa vazio ou longo demais", () => {
        expect(barcodeSchema.parse(" 789 100 ")).toBe("789100")
        expect(barcodeSchema.safeParse("--").success).toBe(false)
        expect(barcodeSchema.safeParse("1".repeat(41)).success).toBe(false)
    })
})

describe("bloqueio de repetição", () => {
    it("um código novo dispara na hora; o mesmo fica bloqueado até 3 s enquanto continua no quadro", () => {
        const gate = createScanGate()
        expect(gate.observe(["A"], 0)).toBe("A")
        gate.lock("A", 1000)
        expect(gate.observe(["A"], 1200)).toBeNull()
        expect(gate.observe(["A"], 3900)).toBeNull()
        expect(gate.observe(["A"], 4000)).toBe("A")
    })

    it("sair do quadro por 800 ms libera o mesmo código", () => {
        const gate = createScanGate()
        gate.lock("A", 0)
        expect(gate.observe([], 300)).toBeNull()
        expect(gate.observe(["A"], 500)).toBeNull()
        expect(gate.observe([], 1000)).toBeNull()
        expect(gate.observe([], 1300)).toBeNull()
        expect(gate.observe(["A"], 1400)).toBe("A")
    })

    it("um código diferente dispara mesmo com outro bloqueado", () => {
        const gate = createScanGate()
        gate.lock("A", 0)
        expect(gate.observe(["A", "B"], 100)).toBe("B")
    })

    it("fechar B não libera A enquanto os dois continuam visíveis", () => {
        const gate = createScanGate()
        expect(gate.observe(["A", "B"], 0)).toBe("A")
        gate.lock("A", 100)
        expect(gate.observe(["A", "B"], 200)).toBe("B")
        gate.lock("B", 300)
        expect(gate.observe(["A", "B"], 400)).toBeNull()
        expect(gate.observe(["A", "B"], 3099)).toBeNull()
        expect(gate.observe(["A", "B"], 3100)).toBe("A")
        expect(gate.observe(["B"], 3200)).toBeNull()
        expect(gate.observe(["B"], 3300)).toBe("B")
    })
})

describe("situação do código desconhecido diante do envio", () => {
    it("sem envio ou rascunho sem produto escaneado: novo; sem agente: indisponível", () => {
        expect(unknownScanFlow(null, "1", true)).toBe("novo")
        expect(unknownScanFlow(submission({ texto: "arroz" }), "1", true)).toBe("novo")
        expect(unknownScanFlow(null, "1", false)).toBe("indisponivel")
    })

    it("mesmo código: retoma em qualquer etapa, inclusive erro; outro código: outro pendente", () => {
        for (const status of ["rascunho", "processando", "conferencia", "erro"] as const) expect(unknownScanFlow(submission({ status, escaneado: { codigo: "1" } }), "1", true)).toBe("retomar")
        expect(unknownScanFlow(submission({ escaneado: { codigo: "1" } }), "2", true)).toBe("outro-pendente")
    })

    it("lendo, em conferência ou com erro SEM produto escaneado: envio em andamento", () => {
        for (const status of ["processando", "conferencia", "erro"] as const) expect(unknownScanFlow(submission({ status }), "1", true)).toBe("envio-em-andamento")
    })

    it("a etapa do painel vem do envio", () => {
        expect(unknownScanStep(null)).toBe("fotos")
        expect(unknownScanStep(submission({ escaneado: { codigo: "1" } }))).toBe("fotos")
        expect(unknownScanStep(submission({ status: "processando", escaneado: { codigo: "1" } }))).toBe("lendo")
        expect(unknownScanStep(submission({ status: "conferencia", escaneado: { codigo: "1" } }))).toBe("conferencia")
        expect(unknownScanStep(submission({ status: "erro", escaneado: { codigo: "1" } }))).toBe("erro")
    })
})

describe("WASM do ZXing hospedado no app", () => {
    it("o arquivo em public/ é o da versão instalada da biblioteca (atualizou o pacote, troque o arquivo)", () => {
        const file = readFileSync(join(process.cwd(), "public", ZXING_WASM_PATH))
        expect(createHash("sha256").update(file).digest("hex")).toBe(ZXING_WASM_SHA256)
    })
})
