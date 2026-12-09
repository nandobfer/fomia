import { PANTRY_PROMPT_ITEMS_LIMIT, PANTRY_UNITS } from "../constants"
import { uniqueCategories } from "../normalize"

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
    /** Critério único de "mais recente" para o corte. */
    updatedAt: Date
}

const RESPONSE_SHAPE = `{
  "itens": [
    {
      "nome": "Arroz branco",
      "quantidade": 10,
      "unidade": "kg",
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
      "foraDaNota": false
    }
  ]
}`

const BASE_INSTRUCTIONS = `Você é o Agente de Despensa de um app de receitas. Você lê o que a pessoa enviou (texto, fotos de embalagem e fotos de nota fiscal) e propõe os itens que ela tem em casa. A pessoa confere tudo antes de salvar.

Regras dos itens:
- Cada item tem nome, quantidade (número maior que zero, ponto como separador decimal) e unidade. A unidade é uma destas: ${PANTRY_UNITS.join(", ")} ("l" = litro, "unidade" = contagem).
- Medida de embalagem não é unidade: converta para a medida útil na receita. "2 pacotes de arroz 5 kg" vira 10 kg. "1 dúzia de ovos" vira 12 unidade. Quando a embalagem não informa peso nem volume, use a quantidade de embalagens em "unidade".
- Um atributo que não aparece em nenhuma fonte fica null (ou lista vazia). NUNCA invente marca, código de barras nem informação nutricional.
- Nome curto e genérico do produto em português (ex.: "Arroz branco", "Leite integral"), sem marca nem peso no nome. Categorias curtas (ex.: "Grãos", "Laticínios"); prefira as categorias que a pessoa já usa.
- Informação nutricional: use a tabela da embalagem (porção, valor energético em kcal, carboidratos, açúcares totais e adicionados, proteínas, gorduras totais, saturadas e trans e fibra alimentar em g, sódio em mg). Vitaminas, minerais e outras linhas vão em "nutricionalExtra".
- "fotos": ids das fotos de EMBALAGEM daquele produto, a frente primeiro. Fotos de nota fiscal nunca entram em "fotos".

Nota fiscal com embalagens:
- A nota fiscal é a fonte de verdade para o NOME e a QUANTIDADE de cada item. Converta a quantidade da nota para a unidade útil (ex.: 2 × "ARROZ 5KG" = 10 kg).
- As fotos de embalagem só completam os outros campos (marca, categorias, código de barras, informação nutricional e a unidade quando a nota não a traz) do item da nota correspondente.
- O texto da pessoa é instrução complementar, mas não muda o nome nem a quantidade que vieram da nota.
- Uma embalagem sem item correspondente na nota vira um item próprio com "foraDaNota": true e quantidade 1 unidade (ou o peso/volume da embalagem).
- Sem nota fiscal, "foraDaNota" é sempre false.

Se nada no envio for um alimento ou produto de despensa, responda {"itens": []}.

Responda SOMENTE com um objeto JSON neste formato, sem texto em volta:
${RESPONSE_SHAPE}`

/** Instruções completas: as do agente seguidas das extras do administrador (Integrações › Agentes). */
export function buildPantryInstructions(extra: string): string {
    const trimmed = extra.trim()
    return trimmed ? `${BASE_INSTRUCTIONS}\n\nInstruções extras do administrador:\n${trimmed}` : BASE_INSTRUCTIONS
}

/** Até `limit` itens, do mais recente (corte depois de ordenar), devolvidos em ordem cronológica. */
export function recentPantryItems<T extends { updatedAt: Date }>(items: readonly T[], limit = PANTRY_PROMPT_ITEMS_LIMIT): T[] {
    return [...items]
        .sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime())
        .slice(0, limit)
        .reverse()
}

/** Pedido do envio: o texto, a lista rotulada das fotos (na ordem dos arquivos) e as categorias já usadas. */
export function buildPantryPrompt(input: { texto: string; fotos: readonly PromptPhoto[]; despensa: readonly PromptPantryItem[] }): string {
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
    const recentes = recentPantryItems(input.despensa)
    // Categorias do item mais recente primeiro (as em uso agora ganham a grafia).
    const categorias = uniqueCategories([...recentes].reverse().flatMap((item) => item.categorias))
    if (categorias.length) parts.push(`Categorias que a pessoa já usa: ${categorias.join(", ")}`)
    if (recentes.length) parts.push(`Itens que a pessoa já tem (para manter os mesmos nomes): ${recentes.map((item) => item.nome).join(", ")}`)
    return parts.join("\n\n")
}
