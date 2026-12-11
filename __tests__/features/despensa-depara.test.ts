import { describe, expect, it } from "vitest"
import { deparaTokens, filterDeparaProducts, suggestDeparaTarget, type DeparaProduct } from "@/features/despensa/depara"

/**
 * Similaridade do depara com descrições reais de nota: código vence nome, nome da nota já visto vence nome do produto,
 * todas as palavras do nome do produto precisam aparecer (abreviações aceitas) e o mais específico vence.
 */

const product = (id: string, nome: string, overrides: Partial<DeparaProduct> = {}): DeparaProduct => ({ id, nome, marca: null, codigoBarras: null, nomesNota: [], ...overrides })
const despensa = [
    product("leite-integral", "Leite integral"),
    product("leite-desnatado", "Leite desnatado"),
    product("leite-condensado", "Leite condensado"),
    product("leite", "Leite"),
    product("feijao-carioca", "Feijão carioca"),
    product("feijao-preto", "Feijão preto"),
    product("arroz", "Arroz branco"),
    product("sal", "Sal refinado"),
]
const suggest = (descricao: string, nome = "", extra: { codigo?: string | null; codigoBarras?: string | null } = {}, produtos = despensa) => suggestDeparaTarget({ descricao, nome, codigo: extra.codigo ?? null, codigoBarras: extra.codigoBarras ?? null }, produtos)

describe("suggestDeparaTarget", () => {
    it("abreviação de nota: LEITE INT PIRACANJUBA 1L → Leite integral (o mais específico, não Leite)", () => {
        expect(suggest("LEITE INT PIRACANJUBA 1L")).toBe("leite-integral")
    })

    it("LEITE DESN não casa com Leite integral", () => {
        expect(suggest("LEITE DESN ITALAC 1L")).toBe("leite-desnatado")
        expect(suggest("LEITE DESN ITALAC 1L", "", {}, [product("leite-integral", "Leite integral")])).toBeNull()
    })

    it("LEITE COND MOCA → Leite condensado", () => {
        expect(suggest("LEITE COND MOCA 395G")).toBe("leite-condensado")
    })

    it("FEIJAO CARIOCA 1KG → Feijão carioca (sem acento, medida ignorada)", () => {
        expect(suggest("FEIJAO CARIOCA 1KG")).toBe("feijao-carioca")
        expect(suggest("FEIJ CARIOC KICALDO 1KG")).toBe("feijao-carioca")
    })

    it("ARROZ TIO JOAO T1 5KG → Arroz branco pelo nome que a IA deu", () => {
        expect(suggest("ARROZ TIO JOAO T1 5KG")).toBeNull()
        expect(suggest("ARROZ TIO JOAO T1 5KG", "Arroz branco")).toBe("arroz")
    })

    it("SAB LIQ YPE → vazio (nunca o primeiro qualquer)", () => {
        expect(suggest("SAB LIQ YPE 500ML")).toBeNull()
        // "SAL" de 3 letras não vira prefixo de "salsicha", nem o contrário.
        expect(suggest("SALSICHA PERDIGAO")).toBeNull()
    })

    it("código igual vence o nome; o nome da nota já visto vence o nome do produto", () => {
        const comCodigo = [...despensa, product("leite-x", "Bebida láctea", { codigoBarras: "7891000100103" })]
        expect(suggest("LEITE INT PIRACANJUBA 1L", "", { codigo: "7891000100103" }, comCodigo)).toBe("leite-x")
        expect(suggest("LEITE INT PIRACANJUBA 1L", "", { codigoBarras: "7891000100103" }, comCodigo)).toBe("leite-x")
        const comNome = [...despensa, product("piracanjuba", "Leite da fazenda", { nomesNota: ["Leite int Piracanjuba 1L"] })]
        expect(suggest("LEITE INT PIRACANJUBA 1L", "", {}, comNome)).toBe("piracanjuba")
    })

    it("GTIN confiável e divergente afasta o produto (mesmo nome, outro tamanho); código interno do varejista não", () => {
        // Leite integral 500 ml na nota; na despensa só o de 1 L, com outro GTIN.
        const umLitro = [product("leite-1l", "Leite integral", { codigoBarras: "7891000100103" })]
        expect(suggest("LEITE INT PIRACANJUBA 500ML", "Leite integral", { codigo: "7896024900012" }, umLitro)).toBeNull()
        expect(suggest("LEITE INT PIRACANJUBA 500ML", "Leite integral", { codigoBarras: "7896024900012" }, umLitro)).toBeNull()
        // O alias de nota também não vence o conflito de GTIN.
        const comAlias = [product("leite-1l", "Leite integral", { codigoBarras: "7891000100103", nomesNota: ["LEITE INT PIRACANJUBA 500ML"] })]
        expect(suggest("LEITE INT PIRACANJUBA 500ML", "", { codigo: "7896024900012" }, comAlias)).toBeNull()
        // Código interno (sem formato de GTIN) não é evidência: o nome continua valendo.
        expect(suggest("LEITE INT PIRACANJUBA 1L", "", { codigo: "004512" }, umLitro)).toBe("leite-1l")
        // Os dois campos preenchidos: GTIN em `codigoBarras` e um código interno de 13 dígitos em `codigo` que fecha o
        // verificador e coincide com o GTIN do leite de 1 L. GTINs conflitantes, sem fonte inequívoca: nada sugerido.
        expect(suggest("LEITE INT PIRACANJUBA 500ML", "Leite integral", { codigo: "7891000100103", codigoBarras: "7896024900012" }, umLitro)).toBeNull()
        expect(suggest("LEITE INT PIRACANJUBA 500ML", "Leite integral", { codigo: "7891000100103", codigoBarras: "7896024900012" }, [product("leite", "Leite integral")])).toBeNull()
        // Os dois campos com o mesmo GTIN: fonte inequívoca.
        expect(suggest("LEITE INT 1L", "", { codigo: "7891000100103", codigoBarras: "7891000100103" }, umLitro)).toBe("leite-1l")
        // Código interno não-GTIN igual ao código (não-GTIN) do produto ainda casa; GTIN da linha decide sobre ele.
        expect(suggest("QUEIJO", "", { codigo: "ABC12" }, [product("q", "Queijo minas", { codigoBarras: "ABC12" })])).toBe("q")
        // Produto sem código (ou com código que não é GTIN) segue pelo nome.
        expect(suggest("LEITE INT PIRACANJUBA 1L", "", { codigo: "7896024900012" }, [product("leite", "Leite integral")])).toBe("leite")
    })

    it("empate fica com o primeiro em ordem alfabética; a marca citada desempata antes", () => {
        const empate = [product("b", "Leite integral"), product("a", "Leite integral")]
        expect(suggest("LEITE INT 1L", "", {}, empate)).toBe("a")
        const marca = [product("a", "Leite integral", { marca: "Italac" }), product("b", "Leite integral", { marca: "Piracanjuba" })]
        expect(suggest("LEITE INT PIRACANJUBA 1L", "", {}, marca)).toBe("b")
    })

    it("as palavras significativas ignoram medidas, números e conectivos e expandem abreviações", () => {
        expect(deparaTokens("Refrig Coca-Cola 2L PET c/ 6 UN")).toEqual(["refrigerante", "coca", "cola", "pet"])
    })
})

describe("filterDeparaProducts", () => {
    const produtos = [product("a", "Feijão carioca", { marca: "Kicaldo", codigoBarras: "7891000100103" }), product("b", "Leite integral", { nomesNota: ["LEITE INT ITALAC"] })]
    it("filtra sem acento por nome, marca e nomes da nota, e pelos dígitos do código", () => {
        expect(filterDeparaProducts(produtos, "feijao").map((row) => row.id)).toEqual(["a"])
        expect(filterDeparaProducts(produtos, "kical").map((row) => row.id)).toEqual(["a"])
        expect(filterDeparaProducts(produtos, "italac").map((row) => row.id)).toEqual(["b"])
        expect(filterDeparaProducts(produtos, "100103").map((row) => row.id)).toEqual(["a"])
        expect(filterDeparaProducts(produtos, "  ").map((row) => row.id)).toEqual(["a", "b"])
    })

    it("acha o código alfanumérico (Code-128) como exibido, sem caixa", () => {
        const comLetras = [product("x", "Queijo minas", { codigoBarras: "ABC12" }), product("y", "Leite")]
        expect(filterDeparaProducts(comLetras, "ABC12").map((row) => row.id)).toEqual(["x"])
        expect(filterDeparaProducts(comLetras, "abc").map((row) => row.id)).toEqual(["x"])
        expect(filterDeparaProducts(comLetras, "C1").map((row) => row.id)).toEqual(["x"])
    })
})
