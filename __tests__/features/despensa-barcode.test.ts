import { describe, expect, it, vi } from "vitest"
import { acceptableDetectedCodes, expandUpcE, validGtin } from "@/features/despensa/barcode/gtin"
import { detectInVariants, detectPhotoCodes } from "@/features/despensa/barcode/photo-codes"
import type { CodeDetector } from "@/features/despensa/barcode/detector"

/** Código de barras nas fotos: dígito verificador dos GTIN e as tentativas do leitor do aparelho, que nunca bloqueia. */

describe("validGtin", () => {
    it("aceita EAN-13, EAN-8, UPC-A, GTIN-14 e UPC-E com o dígito verificador certo", () => {
        expect(validGtin("7891000100103")).toBe(true)
        expect(validGtin("96385074")).toBe(true)
        expect(validGtin("036000291452")).toBe(true)
        expect(validGtin("17891000100100")).toBe(true)
        expect(validGtin("01234565")).toBe(true)
        expect(expandUpcE("01234565")).toBe("012345000065")
    })

    it("recusa dígito verificador errado, tamanho que não é GTIN e texto", () => {
        expect(validGtin("7891000100104")).toBe(false)
        expect(validGtin("789100010010")).toBe(false)
        expect(validGtin("12345")).toBe(false)
        expect(validGtin("ABC1234567890")).toBe(false)
        expect(validGtin(null)).toBe(false)
    })

    it("dos códigos lidos no aparelho ficam os GTIN certos e o Code-128, sem repetir", () => {
        expect(acceptableDetectedCodes(["7891000100103", "7891000100104", "789-100-010-0103", "LOTE42", 3])).toEqual(["7891000100103", "LOTE42"])
    })
})

describe("detectPhotoCodes", () => {
    const detector = (answers: (string[] | Error)[]): CodeDetector & { calls: number } => {
        const fake = {
            calls: 0,
            detect: vi.fn(async () => {
                const answer = answers[fake.calls++] ?? []
                if (answer instanceof Error) throw answer
                return answer.map((rawValue) => ({ rawValue }))
            }),
        }
        return fake
    }
    const variants = (count: number) => Array.from({ length: count }, (_, index) => vi.fn(async () => ({ variant: index }) as unknown as ImageBitmapSource))

    it("tenta as versões da foto em ordem e para no primeiro código aceito", async () => {
        const fake = detector([[], ["7891000100104"], ["7891000100103"], ["7896024900012"]])
        const tries = variants(5)
        expect(await detectInVariants(tries, fake)).toEqual(["7891000100103"])
        expect(fake.calls).toBe(3)
        expect(tries[3]).not.toHaveBeenCalled()
    })

    it("versão que falha segue para a próxima; nenhuma leitura devolve []", async () => {
        expect(await detectInVariants(variants(3), detector([new Error("decodificador"), [], ["7891000100103"]]))).toEqual(["7891000100103"])
        expect(await detectInVariants(variants(2), detector([[], []]))).toEqual([])
    })

    it("passado o tempo, para de tentar", async () => {
        let now = 0
        const fake = detector([[], [], ["7891000100103"]])
        const tries = variants(3).map((variant) =>
            vi.fn(async () => {
                now += 1500
                return variant()
            }),
        )
        expect(await detectInVariants(tries, fake, 2000, () => now)).toEqual([])
        expect(tries[2]).not.toHaveBeenCalled()
    })

    it("foto que o navegador não decodifica (ex.: HEIC no Chrome) devolve [] sem lançar", async () => {
        const original = globalThis.createImageBitmap
        globalThis.createImageBitmap = vi.fn(async () => {
            throw new DOMException("The source image could not be decoded.", "InvalidStateError")
        }) as typeof createImageBitmap
        try {
            const fake = detector([["7891000100103"]])
            expect(await detectPhotoCodes(new Blob(["x"], { type: "image/heic" }), { detector: fake })).toEqual([])
            expect(fake.calls).toBe(0)
        } finally {
            globalThis.createImageBitmap = original
        }
    })
})
