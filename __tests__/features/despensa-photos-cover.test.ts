import { describe, expect, it } from "vitest"
import { appendPhotos, coverOf, prependAsCover, removePhoto, setCover, withCover } from "@/features/despensa/photos"

/** Fotos do produto: com fotos, sempre exatamente uma capa; acrescentar não troca a capa; o teto nunca tira as atuais. */

const ids = (fotos: { id: string; capa?: boolean }[]) => fotos.map((foto) => `${foto.id}${foto.capa ? "*" : ""}`)

describe("capa do produto", () => {
    it("sem marcação, a primeira vira a capa; com várias marcadas, fica só a primeira; sem fotos, nenhuma", () => {
        expect(ids(withCover([{ id: "a" }, { id: "b" }]))).toEqual(["a*", "b"])
        expect(ids(withCover([{ id: "a" }, { id: "b", capa: true }, { id: "c", capa: true }]))).toEqual(["a", "b*", "c"])
        expect(withCover([])).toEqual([])
        expect(coverOf([])).toBeNull()
        expect(coverOf([{ id: "a" }, { id: "b", capa: true }])?.id).toBe("b")
    })

    it("acrescentar mantém a capa escolhida; num produto sem foto, a primeira nova vira a capa", () => {
        expect(ids(appendPhotos([{ id: "a" }, { id: "b", capa: true }], [{ id: "c" }]).fotos)).toEqual(["a", "b*", "c"])
        expect(ids(appendPhotos([], [{ id: "c" }, { id: "d" }]).fotos)).toEqual(["c*", "d"])
        expect(ids(appendPhotos([{ id: "a", capa: true }], [{ id: "a" }, { id: "b" }, { id: "b" }]).fotos)).toEqual(["a*", "b"])
    })

    it("acima do teto, as novas ficam de fora (contadas) e as atuais nunca saem", () => {
        const atuais = Array.from({ length: 11 }, (_, index) => ({ id: `f${index}`, capa: index === 3 }))
        const result = appendPhotos(atuais, [{ id: "n1" }, { id: "n2" }, { id: "n3" }], 12)
        expect(result.descartadas).toBe(2)
        expect(result.fotos.map((foto) => foto.id)).toEqual([...atuais.map((foto) => foto.id), "n1"])
        expect(coverOf(result.fotos)?.id).toBe("f3")
    })

    it("escolher a capa marca só ela; foto que não está no produto devolve null", () => {
        expect(ids(setCover([{ id: "a", capa: true }, { id: "b" }], "b")!)).toEqual(["a", "b*"])
        expect(setCover([{ id: "a" }], "x")).toBeNull()
    })

    it("foto nova do painel entra na frente como capa; remover a capa passa a capa para a próxima", () => {
        expect(ids(prependAsCover([{ id: "a", capa: true }, { id: "b" }], { id: "n" }))).toEqual(["n*", "a", "b"])
        expect(ids(removePhoto([{ id: "a" }, { id: "b", capa: true }, { id: "c" }], "b"))).toEqual(["a*", "c"])
        expect(removePhoto([{ id: "a", capa: true }], "a")).toEqual([])
    })
})
