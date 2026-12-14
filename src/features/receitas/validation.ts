import type { PantryContentUnit, PantryPackageType } from "@/features/despensa/constants"
import { roundQuantity } from "@/features/despensa/units"
import { basicOf } from "./basics"
import type { PantryUsageLevel } from "./constants"
import { isExpired } from "./expiry"
import { chefAnswerSchema, type ChefAnswer } from "./schemas"
import type { RecipeContent, RecipeIngredient } from "./types"
import { derivedConsumption, renderStepText, sameProduct, stepRefs, stripStepRefs } from "./ingredient-match"
import { preparationProblems, stripUtensilPhrases, unknownPreparationWords } from "./preparation-lexicon"
import { isTermCovered, mentionedTerms, wordsOf } from "./vocabulary"

/**
 * Validação da resposta do Agente Chef (módulo PURO), antes de gravar ou exibir. Devolve a receita pronta para gravar
 * ou a lista de problemas em pt-BR, que vira o pedido de correção ao chef. Regras:
 *
 * 1. formato (Zod): medida legível e quantidade positiva (só "a gosto" dispensa o número);
 * 2. ids de ingrediente únicos e passos numerados 1..n;
 * 3. o preparo cita ingrediente só pela referência `{iN}` da lista (o `usa` sai delas e, se vier, precisa bater), e
 *    todo ingrediente da lista é usado em algum passo;
 * 4. ingrediente do vocabulário escrito por extenso no texto é recusado (fora da lista, ou sem a referência), e o resto
 *    do texto livre só pode ter palavras de preparo (`preparation-lexicon.ts`): qualquer outra palavra é recusada;
 * 5. básicos viram origem "básico" (e só eles podem ser básicos);
 * 6. origem despensa: vínculo existente com o mesmo produto, item disponível (com quantidade e não vencido), consumo
 *    > 0 — derivado da quantidade exibida quando a conversão é direta — e a soma dentro do disponível;
 * 7. posição 1 do slider: nada para comprar;
 * 8. na criação, as porções pedidas; no ajuste, o resumo "o que mudou".
 */

/** Item da despensa como o chef vê (`ref` curta `D1…Dn`). */
export interface ChefPantryEntry {
    ref: string
    itemId: string
    nome: string
    quantidade: number
    embalagem: PantryPackageType
    conteudoValor: number | null
    conteudoUnidade: PantryContentUnit | null
    validade: string | null
}

export interface ValidationContext {
    tipo: "criar" | "ajustar"
    porcoes: number
    slider: PantryUsageLevel
    despensa: readonly ChefPantryEntry[]
    today: string
}

export type ValidationResult = { ok: true; receita: RecipeContent; oQueMudou: string | null } | { ok: false; problemas: string[] }

const EPSILON = 1e-9
const MAX_PROBLEMS = 15

export const isPantryEntryAvailable = (entry: Pick<ChefPantryEntry, "quantidade" | "validade">, today: string) => entry.quantidade > 0 && !isExpired(entry.validade, today)

function schemaProblems(raw: unknown): { answer: ChefAnswer } | { problemas: string[] } {
    const parsed = chefAnswerSchema.safeParse(raw)
    if (parsed.success) return { answer: parsed.data }
    const paths = [...new Set(parsed.error.issues.map((issue) => issue.path.join(".") || "(raiz)"))].slice(0, 8)
    return { problemas: [`A resposta não segue o formato JSON pedido (campos com problema: ${paths.join(", ")}). Devolva o objeto completo no formato descrito.`] }
}

export function validateChefAnswer(raw: unknown, ctx: ValidationContext): ValidationResult {
    const schema = schemaProblems(raw)
    if ("problemas" in schema) return { ok: false, problemas: schema.problemas }
    const answer = schema.answer
    const problemas: string[] = []
    const byRef = new Map(ctx.despensa.map((entry) => [entry.ref.toUpperCase(), entry]))

    // 2. Ids únicos e passos em ordem.
    const ids = new Set<string>()
    for (const ingredient of answer.ingredientes) {
        if (ids.has(ingredient.id)) problemas.push(`O id de ingrediente "${ingredient.id}" está repetido; use um id por ingrediente.`)
        ids.add(ingredient.id)
    }
    answer.passos.forEach((step, index) => {
        if (step.numero !== index + 1) problemas.push(`Os passos precisam estar numerados em ordem, de 1 a ${answer.passos.length} (o ${index + 1}º veio com o número ${step.numero}).`)
    })

    // 3. Referências `{iN}` do preparo (a única forma de citar ingrediente), `usa` coerente com elas e ingredientes sem uso.
    const used = new Set<string>()
    const stepUses = new Map<number, string[]>()
    for (const step of answer.passos) {
        const refs = [...new Set(stepRefs(step.texto))]
        for (const id of refs) {
            if (!ids.has(id)) problemas.push(`O passo ${step.numero} cita {${id}}, que não está na lista de ingredientes.`)
            used.add(id)
        }
        const declared = [...new Set(step.usa)]
        if (declared.length && (declared.length !== refs.length || declared.some((id) => !refs.includes(id))))
            problemas.push(`O passo ${step.numero} declara em "usa" [${declared.join(", ")}], mas o texto cita [${refs.join(", ")}]. Cite no texto, com {iN}, exatamente os ingredientes que o passo usa.`)
        stepUses.set(step.numero, refs)
    }
    for (const ingredient of answer.ingredientes) {
        if (!used.has(ingredient.id)) problemas.push(`O ingrediente "${ingredient.nome}" está na lista mas não é usado em nenhum passo; use-o no preparo ou tire-o da lista.`)
    }

    // 5 e 6. Origem de cada ingrediente.
    const consumo = new Map<string, number>()
    const ingredientes: RecipeIngredient[] = []
    for (const ingredient of answer.ingredientes) {
        const base = { id: ingredient.id, nome: ingredient.nome, quantidade: ingredient.quantidade, medida: ingredient.medida, itemId: null, nomeItem: null, consumoEmbalagens: null, embalagem: null, validade: null }
        if (basicOf(ingredient.nome)) {
            ingredientes.push({ ...base, origem: "basico" })
            continue
        }
        if (ingredient.origem === "basico") {
            problemas.push(`"${ingredient.nome}" não é um dos básicos (água, sal, óleo, açúcar e pimenta-do-reino); use a origem "despensa" ou "comprar".`)
            continue
        }
        if (ingredient.origem === "comprar") {
            if (ctx.slider === 1) problemas.push(`Na posição "Apenas itens da despensa" nada pode ser comprado, mas "${ingredient.nome}" está como "comprar". Use só itens disponíveis da despensa e os básicos.`)
            ingredientes.push({ ...base, origem: "comprar" })
            continue
        }
        const entry = ingredient.ref ? byRef.get(ingredient.ref.toUpperCase()) : undefined
        if (!entry) {
            problemas.push(`"${ingredient.nome}" está como "despensa" mas o vínculo "${ingredient.ref ?? ""}" não existe; use uma referência D da despensa.`)
            continue
        }
        if (!isPantryEntryAvailable(entry, ctx.today)) {
            const why = entry.quantidade <= 0 ? "está em falta" : "está vencido"
            problemas.push(`"${ingredient.nome}" usa ${entry.ref} (${entry.nome}), que ${why} e não pode ser usado${ctx.slider === 1 ? "" : "; se precisar dele, coloque como \"comprar\""}.`)
            continue
        }
        if (!sameProduct(ingredient.nome, entry.nome)) {
            problemas.push(`"${ingredient.nome}" está ligado a ${entry.ref} (${entry.nome}), que é outro produto. Ligue cada ingrediente ao item da despensa dele, com um nome que o identifique.`)
            continue
        }
        // A quantidade exibida manda quando a conversão é direta (300 g de um pacote de 500 g = 0,6): o teto do estoque e o
        // desconto do "Cozinhei" usam a mesma fração que a pessoa lê.
        const fracao = derivedConsumption(ingredient.quantidade, ingredient.medida, entry) ?? ingredient.consumoEmbalagens
        if (!fracao || fracao <= 0) {
            problemas.push(`"${ingredient.nome}" (${entry.ref}) precisa de "consumoEmbalagens": a fração da embalagem usada, maior que zero.`)
            continue
        }
        consumo.set(entry.ref, (consumo.get(entry.ref) ?? 0) + fracao)
        // Nome canônico: o ingrediente se chama como o item vinculado (o que a receita mostra é o que o "Cozinhei" desconta).
        ingredientes.push({ ...base, nome: entry.nome, origem: "despensa", itemId: entry.itemId, nomeItem: entry.nome, consumoEmbalagens: roundQuantity(fracao), embalagem: entry.embalagem, validade: entry.validade })
    }
    for (const [ref, total] of consumo) {
        const entry = byRef.get(ref.toUpperCase())!
        if (total > entry.quantidade + EPSILON) problemas.push(`O consumo de ${ref} (${entry.nome}) soma ${roundQuantity(total)} embalagem(ns), mas só há ${entry.quantidade}. Use no máximo o disponível${ctx.slider === 1 ? "" : " e coloque o excedente como \"comprar\""}.`)
    }

    // 4. Ingrediente escrito por extenso no preparo (fora das referências): fora da lista, ou sem a referência `{iN}`.
    const names = answer.ingredientes.flatMap((ingredient) => {
        const entry = ingredient.ref ? byRef.get(ingredient.ref.toUpperCase()) : undefined
        return entry ? [ingredient.nome, entry.nome] : [ingredient.nome]
    })
    const preparations: { numero: number; texto: string; skip: ReadonlySet<string> }[] = []
    for (const step of answer.passos) {
        const free = stripUtensilPhrases(stripStepRefs(step.texto))
        const terms = mentionedTerms(free)
        for (const term of terms) {
            if (!isTermCovered(term, names)) problemas.push(`O passo ${step.numero} cita "${term}", que não está na lista de ingredientes. Inclua-o na lista (com quantidade e origem) ou tire-o do preparo.`)
            else problemas.push(`O passo ${step.numero} escreve "${term}" por extenso; cite os ingredientes no texto só pela referência {iN} da lista.`)
        }
        // 4b. O resto do texto livre só pode ter palavras de preparo: um ingrediente fora do vocabulário ("queijo ralado",
        // "wasabi") também é barrado. As palavras dos termos já apontados acima não se repetem.
        const reported = new Set(terms.flatMap((term) => wordsOf(term)))
        for (const word of unknownPreparationWords(free).filter((item) => !reported.has(item)))
            problemas.push(`O passo ${step.numero} usa a palavra "${word}", que não é de preparo. Se for ingrediente, inclua-o na lista e cite-o por {iN}; senão, reescreva o passo só com verbos, utensílios, tempo, temperatura e ponto.`)
        preparations.push({ numero: step.numero, texto: step.texto, skip: reported })
    }
    // 4c. Preparações que também são insumo (caldo, molho, massa...): só valem produzidas na própria receita.
    problemas.push(...preparationProblems(preparations))

    // 8. Porções e "o que mudou".
    if (ctx.tipo === "criar" && answer.porcoes !== ctx.porcoes) problemas.push(`A receita precisa render ${ctx.porcoes} porções (veio com ${answer.porcoes}).`)
    if (ctx.tipo === "ajustar" && !answer.oQueMudou) problemas.push(`Explique em "oQueMudou" o que mudou em relação à receita anterior.`)

    if (problemas.length) return { ok: false, problemas: [...new Set(problemas)].slice(0, MAX_PROBLEMS) }
    const nameById = new Map(ingredientes.map((ingredient) => [ingredient.id, ingredient.nome]))
    return {
        ok: true,
        oQueMudou: ctx.tipo === "ajustar" ? answer.oQueMudou : null,
        receita: {
            titulo: answer.titulo,
            descricao: answer.descricao,
            porcoes: answer.porcoes,
            tempoPreparoMin: answer.tempoPreparoMin,
            ingredientes,
            passos: answer.passos.map((step) => ({ numero: step.numero, texto: renderStepText(step.texto, nameById), usa: stepUses.get(step.numero) ?? [] })),
        },
    }
}
