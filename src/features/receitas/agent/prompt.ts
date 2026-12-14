import type { PantryContentUnit, PantryPackageType } from "@/features/despensa/constants"
import { formatPackaging } from "@/features/despensa/units"
import { EXPIRY_SOON_DAYS, PANTRY_USAGE_LABELS, PANTRY_USAGE_RULES, RECIPE_BASICS, RECIPE_PROMPT_ITEMS_LIMIT } from "../constants"
import { daysUntil, expiresSoon } from "../expiry"
import type { RecipeContent, RecipeRequest } from "../types"
import { isPantryEntryAvailable, type ChefPantryEntry } from "../validation"

/**
 * Instruções e prompt do Agente Chef (módulo PURO). As instruções fixas (sem data nem identificadores) descrevem o
 * cozinheiro e o formato; o prompt traz a despensa com referências curtas (`D1…Dn`), o pedido e, no ajuste, a receita
 * atual. Itens "Em falta" e vencidos vão numa seção própria, marcados como indisponíveis.
 */

const RESPONSE_SHAPE = `{
  "titulo": "nome da receita",
  "descricao": "uma ou duas frases convidativas",
  "porcoes": 2,
  "tempoPreparoMin": 35,
  "ingredientes": [
    { "id": "i1", "nome": "Arroz branco", "quantidade": 1, "medida": "xícara", "origem": "despensa", "ref": "D1", "consumoEmbalagens": 0.2 },
    { "id": "i2", "nome": "Sal", "quantidade": null, "medida": "a gosto", "origem": "basico" },
    { "id": "i3", "nome": "Cebola", "quantidade": 1, "medida": "unidade média", "origem": "comprar" }
  ],
  "passos": [
    { "numero": 1, "texto": "Pique {i3} e refogue ...", "usa": ["i3"] }
  ],
  "oQueMudou": null
}`

const BASE_INSTRUCTIONS = `Você é o Agente Chef do FomIA: um cozinheiro amigável e prático que cria receitas realistas para uma cozinha doméstica comum.

Regras obrigatórias:
- Nunca faça perguntas. Decida sozinho com o que recebeu e entregue sempre uma receita completa.
- Respeite TODAS as restrições e preferências informadas.
- A receita rende exatamente o número de porções pedido, com quantidades dimensionadas para ele.
- Respeite a regra do slider de uso da despensa.
- Básicos sempre disponíveis, em qualquer posição: ${RECIPE_BASICS.join(", ")}. Use a origem "basico" para eles; eles nunca são compra.
- Itens da despensa: só os da seção "Disponíveis", pela referência (D1, D2...), com um nome que identifique aquele item (nunca ligue um ingrediente a outro produto) e "consumoEmbalagens" = fração de UMA embalagem usada (ex.: 300 g de um pacote de 1 kg = 0.3). Prefira medidas na unidade do conteúdo do item (g, kg, ml, L, unidades) ou na própria embalagem ("1 lata"): a fração é conferida por elas. A soma do consumo de um item não passa da quantidade disponível. Se precisar de mais, o excedente vai numa linha separada com origem "comprar" (só quando o slider permite comprar).
- Itens da seção "Indisponíveis" (em falta ou vencidos) nunca têm origem "despensa". Itens vencidos nunca são usados.
- No texto dos passos, cite TODO ingrediente SOMENTE pela referência entre chaves ({i1}, {i2}...), nunca pelo nome por extenso, inclusive água e sal: "Refogue {i3} em {i4}". O app troca a referência pelo nome. Assim todo ingrediente do preparo está na lista. Todo ingrediente da lista é citado em algum passo. Fora das referências, escreva só com verbos de cozinha, utensílios, tempo, temperatura, ponto e textura ("Leve ao forno a 180 °C por 25 minutos, até dourar"): nenhuma outra palavra de alimento. Massa, molho, caldo, recheio, cobertura, creme e purê só aparecem por extenso quando a própria receita os produz: apresente ao produzir com "até formar", "até virar" ou "até obter", na mesma frase e depois dos ingredientes que a formam ("bata {i1} com {i2} até formar uma massa"; nunca "pronto") e depois cite com artigo definido ("abra a massa"); se forem insumo, entram na lista e são citados por {iN}.
- Nos ingredientes da despensa, use como "nome" o nome do item da despensa: a receita mostra o nome do item vinculado.
- Os passos são numerados de 1 a N, em ordem lógica e coerente (pré-preparo, cozimento, finalização), e "usa" lista exatamente os ids citados no texto do passo.
- Todo ingrediente tem "quantidade" (número maior que zero) e "medida" legível ("2 colheres de sopa", "300 g", "1 xícara"); só "quantidade": null com "medida": "a gosto".
- Nunca invente ingrediente fora da lista e nunca use ingrediente que fere as restrições.

Responda APENAS com um objeto JSON, sem texto antes ou depois, neste formato:
${RESPONSE_SHAPE}

"origem" é "despensa", "basico" ou "comprar". "ref" e "consumoEmbalagens" só na origem "despensa". "oQueMudou" é null, exceto no ajuste de uma receita, quando resume em uma ou duas frases o que mudou.`

/** Instruções do chef: as regras fixas mais as "Instruções extras" do admin. */
export function buildChefInstructions(extra: string): string {
    const trimmed = extra.trim()
    return trimmed ? `${BASE_INSTRUCTIONS}\n\nInstruções extras de quem administra o FomIA:\n${trimmed}` : BASE_INSTRUCTIONS
}

export interface PantryRow {
    _id: { toString(): string } | string
    nome: string
    quantidade: number
    embalagem: PantryPackageType
    conteudoValor?: number | null
    conteudoUnidade?: PantryContentUnit | null
    validade?: string | null
}

/**
 * Despensa como o chef vê: ordenada (o que vence antes primeiro, depois sem validade, por nome) ANTES do teto de 300
 * itens, com as referências `D1…Dn` dadas depois da ordem.
 */
export function buildChefPantry(items: readonly PantryRow[], limit = RECIPE_PROMPT_ITEMS_LIMIT): ChefPantryEntry[] {
    const sorted = [...items].sort((a, b) => {
        const va = a.validade ?? "9999-99-99"
        const vb = b.validade ?? "9999-99-99"
        return va === vb ? a.nome.localeCompare(b.nome, "pt-BR") : va < vb ? -1 : 1
    })
    return sorted.slice(0, limit).map((item, index) => ({
        ref: `D${index + 1}`,
        itemId: String(item._id),
        nome: item.nome,
        quantidade: item.quantidade,
        embalagem: item.embalagem,
        conteudoValor: item.conteudoValor ?? null,
        conteudoUnidade: item.conteudoUnidade ?? null,
        validade: item.validade ?? null,
    }))
}

function pantryLine(entry: ChefPantryEntry, today: string): string {
    const packaging = formatPackaging({ quantidade: entry.quantidade, embalagem: entry.embalagem, conteudoValor: entry.conteudoValor, conteudoUnidade: entry.conteudoUnidade })
    const days = daysUntil(entry.validade, today)
    const validade = entry.validade ? ` · validade ${entry.validade}${days !== null && days >= 0 ? ` (vence em ${days} dia${days === 1 ? "" : "s"})` : ""}` : ""
    return `- ${entry.ref}: ${entry.nome} — ${packaging} (${entry.quantidade} embalagem(ns))${validade}`
}

export interface ChefPromptInput {
    tipo: "criar" | "ajustar"
    pedido: RecipeRequest
    despensa: readonly ChefPantryEntry[]
    today: string
    ajuste?: { receita: RecipeContent; texto: string } | null
    correcao?: { problemas: readonly string[]; respostaAnterior: string } | null
}

/** Receita atual com as referências da despensa de agora (o item que saiu fica sem referência). */
function recipeWithRefs(receita: RecipeContent, despensa: readonly ChefPantryEntry[]) {
    const refOf = new Map(despensa.map((entry) => [entry.itemId, entry.ref]))
    return {
        titulo: receita.titulo,
        descricao: receita.descricao,
        porcoes: receita.porcoes,
        tempoPreparoMin: receita.tempoPreparoMin,
        ingredientes: receita.ingredientes.map((row) => ({
            id: row.id,
            nome: row.nome,
            quantidade: row.quantidade,
            medida: row.medida,
            origem: row.origem,
            ...(row.origem === "despensa" ? { ref: (row.itemId && refOf.get(row.itemId)) ?? null, consumoEmbalagens: row.consumoEmbalagens } : {}),
        })),
        passos: receita.passos,
    }
}

const RESPONSE_PREVIEW_LIMIT = 6000

export function buildChefPrompt(input: ChefPromptInput): string {
    const { pedido, today } = input
    const available = input.despensa.filter((entry) => isPantryEntryAvailable(entry, today))
    const unavailable = input.despensa.filter((entry) => !isPantryEntryAvailable(entry, today))
    const soon = available.filter((entry) => expiresSoon(entry.validade, today))
    const parts: string[] = [`Hoje é ${today}.`]

    parts.push(`## Despensa da pessoa\n### Disponíveis\n${available.length ? available.map((entry) => pantryLine(entry, today)).join("\n") : "(nenhum item disponível)"}`)
    if (unavailable.length) parts.push(`### Indisponíveis (em falta ou vencidos: nunca use como "despensa")\n${unavailable.map((entry) => `- ${entry.ref}: ${entry.nome} — ${entry.quantidade <= 0 ? "em falta" : "vencido"}`).join("\n")}`)

    const restricoes = pedido.restricoes.map((option) => option.rotulo)
    const request = [
        `- Pedido: ${pedido.texto.trim() ? pedido.texto.trim() : "(sem texto: escolha livremente uma boa receita com base na despensa e nas opções)"}`,
        `- Restrições e preferências: ${restricoes.length ? restricoes.join(", ") : "nenhuma"}`,
        `- Porções: ${input.tipo === "ajustar" ? `${input.ajuste?.receita.porcoes ?? pedido.porcoes} (mude só se o ajuste pedir; de 1 a 12)` : pedido.porcoes}`,
        `- Slider de uso da despensa: posição ${pedido.slider} de 5, "${PANTRY_USAGE_LABELS[pedido.slider]}". Regra: ${PANTRY_USAGE_RULES[pedido.slider]}`,
        `- Priorizar itens perto do vencimento: ${pedido.priorizarVencimento ? `sim — prefira os itens que vencem em até ${EXPIRY_SOON_DAYS} dias${soon.length ? ` (${soon.map((entry) => entry.ref).join(", ")})` : " (nenhum agora)"}, sem forçar o que não combina com o pedido` : "não"}`,
        `- Básicos sempre disponíveis: ${RECIPE_BASICS.join(", ")}`,
    ]
    parts.push(`## Pedido original\n${request.join("\n")}`)

    if (input.tipo === "ajustar" && input.ajuste) {
        parts.push(`## Receita atual\n${JSON.stringify(recipeWithRefs(input.ajuste.receita, input.despensa), null, 2)}`)
        parts.push(`## Ajuste pedido\n${input.ajuste.texto.trim()}\n\nDevolva a receita completa já ajustada, seguindo todas as regras (os passos com as referências {iN} no texto), e resuma em "oQueMudou" o que mudou.`)
    } else parts.push("Crie a receita agora.")

    if (input.correcao) {
        const previous = input.correcao.respostaAnterior.slice(0, RESPONSE_PREVIEW_LIMIT)
        parts.push(`## Sua resposta anterior foi recusada\nMotivos:\n${input.correcao.problemas.map((problem) => `- ${problem}`).join("\n")}\n\nResposta anterior:\n${previous}\n\nCorrija todos os motivos e devolva o JSON completo corrigido.`)
    }
    return parts.join("\n\n")
}
