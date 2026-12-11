import { PANTRY_CONTENT_UNITS, PANTRY_PACKAGE_TYPES, PANTRY_PROMPT_ITEMS_LIMIT, type PantrySubmissionMode } from "../constants"
import { uniqueCategories } from "../normalize"
import { formatPackagingUnit, type Packaging } from "../units"

/**
 * Instruções e pedido do Agente de Despensa (módulo PURO). As regras de leitura (fonte de verdade da nota, conversão
 * de embalagem, nada inventado) ficam aqui; as instruções extras do administrador entram no fim.
 */

export interface PromptPhoto {
    id: string
    tipo: "nota" | "embalagem"
}

export interface PromptPantryItem {
    nome: string
    categorias: string[]
    /** Embalagem já cadastrada (para o agente repetir o mesmo tipo e conteúdo). */
    embalagem?: Packaging | null
    /** Critério único de "mais recente" para o corte. */
    updatedAt: Date
}

const RESPONSE_SHAPE = `{
  "itens": [
    {
      "nome": "Arroz branco",
      "quantidade": 2,
      "embalagem": "pacote",
      "conteudoValor": 5 | null,
      "conteudoUnidade": "kg" | null,
      "categorias": ["Grãos"],
      "marca": "Marca X" | null,
      "codigoBarras": "7890000000000" | null,
      "nutricional": {
        "porcaoValor": 50 | null, "porcaoUnidade": "g" | null,
        "valorEnergeticoKcal": null, "carboidratosG": null, "acucaresTotaisG": null, "acucaresAdicionadosG": null,
        "proteinasG": null, "gordurasTotaisG": null, "gordurasSaturadasG": null, "gordurasTransG": null,
        "fibraAlimentarG": null, "sodioMg": null
      } | null,
      "nutricionalExtra": [{ "nome": "Vitamina C", "valor": 15, "unidade": "mg" }],
      "fotos": ["F2", "F3"],
      "foraDaNota": false,
      "validade": "2027-03-31" | null
    }
  ]
}`

const BASE_INSTRUCTIONS = `Você é o Agente de Despensa de um app de receitas. Você lê o que a pessoa enviou (texto, fotos de embalagem e fotos de nota fiscal) e propõe os itens que ela tem em casa. A pessoa confere tudo antes de salvar.

Regras dos itens:
- Cada item tem nome, quantidade, embalagem e o conteúdo de UMA embalagem. Nunca multiplique nem converta a quantidade em peso ou volume total.
- "quantidade" = NÚMERO DE EMBALAGENS (número maior que zero, ponto como separador decimal).
- "embalagem" = o tipo da embalagem, um destes: ${PANTRY_PACKAGE_TYPES.join(", ")} ("sache" = sachê; "unidade" = produto avulso ou embalagem que não está na lista; "granel" = vendido por peso ou volume, sem embalagem contável).
- "conteudoValor" + "conteudoUnidade" = o que cabe em UMA embalagem (peso, volume ou contagem impresso nela). A unidade é uma destas: ${PANTRY_CONTENT_UNITS.join(", ")} ("l" = litro, "unidade" = contagem dentro da embalagem). Os dois juntos ou os dois null quando a embalagem não informa.
- Exemplos: "2 pacotes de arroz 5 kg" = quantidade 2, embalagem "pacote", conteúdo 5 kg. "1 caixa de 20 mg" = 1, "caixa", 20 mg. "1 dúzia de ovos" = 1, "bandeja", 12 unidade. "3 latas de milho 200 g" = 3, "lata", 200 g. "4 bananas" = 4, "unidade", conteúdo null. Item vendido por peso ("BANANA KG 1,234") = 1, "granel", 1.234 kg.
- O mesmo código de barras é sempre a mesma embalagem com o mesmo conteúdo.
- Um atributo que não aparece em nenhuma fonte fica null (ou lista vazia). NUNCA invente marca, código de barras nem informação nutricional.
- Nome curto e genérico do produto em português (ex.: "Arroz branco", "Leite integral"), sem marca nem peso no nome. Categorias curtas (ex.: "Grãos", "Laticínios"); prefira as categorias que a pessoa já usa.
- Informação nutricional: use a tabela da embalagem (porção, valor energético em kcal, carboidratos, açúcares totais e adicionados, proteínas, gorduras totais, saturadas e trans e fibra alimentar em g, sódio em mg). Vitaminas, minerais e outras linhas vão em "nutricionalExtra".
- "fotos": ids das fotos de EMBALAGEM daquele produto, a frente primeiro. Fotos de nota fiscal nunca entram em "fotos".
- "validade": a data de validade impressa na embalagem, como "AAAA-MM-DD" (só mês e ano: o último dia do mês); null se não estiver legível.
- "codigoBarras": só os dígitos impressos sob as barras, quando estiverem legíveis por inteiro; senão null.

Nota fiscal com embalagens:
- A nota fiscal é a fonte de verdade para o NOME e a QUANTIDADE (número de embalagens) de cada item (ex.: 2 × "ARROZ 5KG" = quantidade 2, "pacote", 5 kg).
- As fotos de embalagem só completam os outros campos (marca, categorias, código de barras, informação nutricional e o tipo e o conteúdo da embalagem quando a nota não os traz) do item da nota correspondente.
- O texto da pessoa é instrução complementar, mas não muda o nome nem a quantidade que vieram da nota.
- Uma embalagem sem item correspondente na nota vira um item próprio com "foraDaNota": true e quantidade 1 (uma embalagem, com o conteúdo impresso nela).
- Sem nota fiscal, "foraDaNota" é sempre false.

Se nada no envio for um alimento ou produto de despensa, responda {"itens": []}.

Responda SOMENTE com um objeto JSON neste formato, sem texto em volta:
${RESPONSE_SHAPE}`

const PRODUCT_INSTRUCTIONS = `Envio de UM produto ("Adicionar produto"):
- Todas as fotos são do MESMO produto (frente, verso, rótulo, tabela nutricional, código de barras). Devolva no máximo UM item, com todas as fotos em "fotos" (a frente primeiro).
- Leia do rótulo tudo o que estiver visível: nome, marca, tipo e conteúdo da embalagem, validade, categorias, informação nutricional e o código de barras.
- "quantidade" = 1, salvo se o texto da pessoa disser outra.
- Se as fotos só mostram o código de barras (nenhum rótulo legível), responda {"itens": []}.`

const NOTA_INSTRUCTIONS = `Envio de NOTA FISCAL ("Enviar nota"):
- Devolva um item por linha de produto da nota, na ordem da nota. Sem fotos de embalagem: "fotos" é sempre [] e "foraDaNota" é false.
- Em cada item, além dos campos acima, copie a linha como impressa: "descricaoNota" (o texto do produto, ex.: "LEITE INT PIRACANJUBA 1L"), "codigoNota" (o código impresso na linha, se houver), "quantidadeNota" (a quantidade impressa), "unidadeNota" ("UN", "KG", "L"...) e "valorTotal" (o valor total da linha, em reais).
- "nome" é o nome curto e genérico do produto (ex.: "Leite integral"); "quantidade", "embalagem" e o conteúdo seguem as regras acima a partir da linha (ex.: 2 UN de "ARROZ 5KG" = 2, "pacote", 5 kg; "BANANA KG 1,234" = 1, "granel", 1.234 kg).
- Ignore descontos, totais, impostos e formas de pagamento.`

/** Instruções completas: as do agente, as do tipo do envio e as extras do administrador (Integrações › Agentes). */
export function buildPantryInstructions(extra: string, modo: PantrySubmissionMode = "texto"): string {
    const parts = [BASE_INSTRUCTIONS]
    if (modo === "produto") parts.push(PRODUCT_INSTRUCTIONS)
    if (modo === "nota") parts.push(NOTA_INSTRUCTIONS)
    const trimmed = extra.trim()
    if (trimmed) parts.push(`Instruções extras do administrador:\n${trimmed}`)
    return parts.join("\n\n")
}

/** Até `limit` itens, do mais recente (corte depois de ordenar), devolvidos em ordem cronológica. */
export function recentPantryItems<T extends { updatedAt: Date }>(items: readonly T[], limit = PANTRY_PROMPT_ITEMS_LIMIT): T[] {
    return [...items]
        .sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime())
        .slice(0, limit)
        .reverse()
}

/** Pedido do envio: o texto, a lista rotulada das fotos (na ordem dos arquivos) e as categorias já usadas. */
export function buildPantryPrompt(input: { texto: string; fotos: readonly PromptPhoto[]; despensa: readonly PromptPantryItem[]; descricaoNota?: string | null }): string {
    const parts: string[] = []
    const texto = input.texto.trim()
    parts.push(texto ? `Texto da pessoa:\n"""\n${texto}\n"""` : "A pessoa não escreveu texto.")
    if (input.fotos.length) {
        const labels = input.fotos.map((foto, index) => `${index + 1}º arquivo = ${foto.id} (${foto.tipo === "nota" ? "nota fiscal" : "embalagem"})`)
        parts.push(`Fotos anexadas, na ordem dos arquivos:\n${labels.join("\n")}`)
        if (!input.fotos.some((foto) => foto.tipo === "nota")) parts.push("Não há nota fiscal neste envio.")
    } else {
        parts.push("Não há fotos neste envio.")
    }
    // Produto novo de um item da nota (depara): a linha ajuda a reconhecer o produto, mas o nome vem do rótulo.
    if (input.descricaoNota?.trim()) parts.push(`Este produto aparece na nota fiscal como "${input.descricaoNota.trim()}". Use o nome lido no rótulo.`)
    const recentes = recentPantryItems(input.despensa)
    // Categorias do item mais recente primeiro (as em uso agora ganham a grafia).
    const categorias = uniqueCategories([...recentes].reverse().flatMap((item) => item.categorias))
    if (categorias.length) parts.push(`Categorias que a pessoa já usa: ${categorias.join(", ")}`)
    if (recentes.length) parts.push(`Itens que a pessoa já tem (para manter os mesmos nomes e embalagens): ${recentes.map((item) => (item.embalagem ? `${item.nome} (${formatPackagingUnit(item.embalagem)})` : item.nome)).join(", ")}`)
    return parts.join("\n\n")
}
