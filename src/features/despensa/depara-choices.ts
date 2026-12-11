import { suggestDeparaTarget } from "./depara"
import { reviewItemSchema, type DeparaDestination, type ReviewItem } from "./schemas"
import type { DeparaLineDto, DeparaReadingDto, PantryItemDto } from "./types"
import { formatQuantity } from "./units"

/**
 * Escolhas do depara na tela (módulo PURO): o que a pessoa decidiu para cada item da nota, a sugestão inicial, a
 * conclusão liberada só com tudo decidido e o corpo do "Concluir". Guardadas no `localStorage` pelo id do envio, para
 * sobreviver a recarregar a página.
 */

/** Item da conferência em edição (a quantidade pode ficar vazia enquanto a pessoa digita). */
export type DeparaDraft = Omit<ReviewItem, "quantidade"> & { quantidade: number | null }

export type DeparaChoice =
    | { tipo: "vazio" }
    /** `leituraId`: vinculado pela leitura das fotos (código já cadastrado); o rótulo e as fotos dessa leitura vão junto. */
    | { tipo: "existente"; id: string; quantidade: number | null; leituraId?: string }
    | { tipo: "ignorar"; antes: DeparaChoice | null }
    /**
     * `aguardando`: pediu "Ler com IA" e espera o resultado; `draft`: o produto lido, conferido pela pessoa;
     * `leituraId`: a leitura de que o `draft` saiu (outra leitura do item o invalida).
     */
    | { tipo: "novo"; aguardando: boolean; draft: DeparaDraft | null; leituraId?: string | null }

export type DeparaChoices = Record<string, DeparaChoice>

/** Sugestão inicial de cada item: o produto mais parecido (com a quantidade da nota) ou vazio. */
export function initialDeparaChoices(linhas: readonly DeparaLineDto[], produtos: readonly PantryItemDto[]): DeparaChoices {
    const out: DeparaChoices = {}
    for (const linha of linhas) {
        const id = suggestDeparaTarget({ descricao: linha.descricao, codigo: linha.codigo, nome: linha.item.nome, codigoBarras: linha.item.codigoBarras }, produtos)
        out[linha.chave] = id ? { tipo: "existente", id, quantidade: linha.item.quantidade } : { tipo: "vazio" }
    }
    return out
}

/** Escolhas guardadas sobre as sugestões: só as dos itens desta nota (outra nota nunca herda escolhas). */
export function mergeStoredChoices(initial: DeparaChoices, stored: unknown): DeparaChoices {
    if (!stored || typeof stored !== "object") return initial
    const out: DeparaChoices = { ...initial }
    for (const chave of Object.keys(initial)) {
        const value = (stored as Record<string, unknown>)[chave]
        if (value && typeof value === "object" && typeof (value as { tipo?: unknown }).tipo === "string") out[chave] = value as DeparaChoice
    }
    return out
}

export const deparaStorageKey = (envioId: string) => `fomia:despensa:depara:${envioId}`

/** O produto novo conferido, pronto para gravar; `null` se ainda falta algo (nome, quantidade...). */
export function draftItem(draft: DeparaDraft | null): ReviewItem | null {
    if (!draft) return null
    const parsed = reviewItemSchema.safeParse({ ...draft, nutricionalExtra: draft.nutricionalExtra.filter((row) => row.nome.trim()) })
    return parsed.success ? parsed.data : null
}

/** Item decidido: produto da despensa com quantidade, ignorado ou produto novo conferido (com foto). */
export function isDecided(choice: DeparaChoice | undefined, existentes: ReadonlySet<string>, temFoto: boolean): boolean {
    if (!choice) return false
    if (choice.tipo === "ignorar") return true
    if (choice.tipo === "existente") return existentes.has(choice.id) && choice.quantidade !== null && choice.quantidade > 0
    if (choice.tipo === "novo") return temFoto && Boolean(choice.leituraId) && draftItem(choice.draft) !== null
    return false
}

/** Quantos itens ainda não têm produto (nem foram ignorados). */
export function pendingCount(linhas: readonly DeparaLineDto[], choices: DeparaChoices, existentes: ReadonlySet<string>, fotosPorItem: ReadonlyMap<string, number>): number {
    return linhas.filter((linha) => !isDecided(choices[linha.chave], existentes, (fotosPorItem.get(linha.chave) ?? 0) > 0)).length
}

/** Corpo do "Concluir" (só com tudo decidido; senão `null`). */
export function deparaPayload(linhas: readonly DeparaLineDto[], choices: DeparaChoices, existentes: ReadonlySet<string>, fotosPorItem: ReadonlyMap<string, number>): { chave: string; destino: DeparaDestination }[] | null {
    const out: { chave: string; destino: DeparaDestination }[] = []
    for (const linha of linhas) {
        const choice = choices[linha.chave]
        if (!isDecided(choice, existentes, (fotosPorItem.get(linha.chave) ?? 0) > 0)) return null
        if (choice!.tipo === "ignorar") out.push({ chave: linha.chave, destino: { tipo: "ignorar" } })
        else if (choice!.tipo === "existente") out.push({ chave: linha.chave, destino: { tipo: "existente", id: choice!.id, quantidade: choice!.quantidade!, ...(choice!.leituraId ? { leituraId: choice!.leituraId } : {}) } })
        else if (choice!.tipo === "novo") out.push({ chave: linha.chave, destino: { tipo: "novo", item: draftItem(choice!.draft)!, leituraId: choice!.leituraId! } })
    }
    return out
}

const money = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" })

/** "2 UN · R$ 9,98" (só o que a nota trouxe). */
export function deparaLineAmount(linha: Pick<DeparaLineDto, "quantidadeNota" | "unidadeNota" | "valor">): string {
    const quantidade = linha.quantidadeNota !== null ? `${formatQuantity(linha.quantidadeNota)}${linha.unidadeNota ? ` ${linha.unidadeNota}` : ""}` : null
    const valor = linha.valor !== null ? money.format(linha.valor) : null
    return [quantidade, valor].filter(Boolean).join(" · ")
}

/** Resumo do topo: "5 itens · 2 sem produto"; tudo decidido, só "5 itens". */
export function deparaSummary(total: number, pendentes: number): string {
    const itens = `${total} ${total === 1 ? "item" : "itens"}`
    return pendentes > 0 ? `${itens} · ${pendentes} sem produto` : itens
}

/** A leitura do item vale para as fotos atuais dele (mesmos ids, em qualquer ordem). */
export function readingMatchesPhotos(reading: Pick<DeparaReadingDto, "fotos"> | undefined, fotos: readonly string[]): boolean {
    if (!reading) return false
    const lidas = new Set(reading.fotos)
    return lidas.size === new Set(fotos).size && fotos.every((id) => lidas.has(id))
}

/**
 * Leituras pedidas que terminaram: o produto lido vira o produto novo (para conferir) e um código que já é de um
 * produto da despensa vira vínculo (com o rótulo e as fotos lidos), com o aviso. O produto lido e o vínculo guardam o
 * id da leitura: se a leitura atual do item for outra (lida de novo, inclusive em outra aba, mesmo das mesmas fotos) ou
 * as fotos mudaram depois, o resultado deixa de valer e o item volta a "Ler com IA". `null` quando nada mudou (a tela
 * aplica durante o render, sem efeito).
 */
export function resolveDeparaReadings(linhas: readonly DeparaLineDto[], choices: DeparaChoices, leituras: readonly DeparaReadingDto[], produtos: readonly Pick<PantryItemDto, "id" | "nome">[], fotosPorItem: ReadonlyMap<string, readonly string[]> = new Map()): { choices: DeparaChoices; notices: Record<string, string>; cleared: string[] } | null {
    const updates: DeparaChoices = {}
    const notices: Record<string, string> = {}
    const cleared: string[] = []
    for (const linha of linhas) {
        const choice = choices[linha.chave]
        const reading = leituras.find((row) => row.chave === linha.chave)
        const leituraId = choice?.tipo === "novo" && !choice.aguardando && choice.draft !== null ? (choice.leituraId ?? null) : choice?.tipo === "existente" && choice.leituraId ? choice.leituraId : undefined
        if (leituraId !== undefined) {
            if (reading?.status !== "pronto" || !leituraId || reading.id !== leituraId || !readingMatchesPhotos(reading, fotosPorItem.get(linha.chave) ?? [])) {
                updates[linha.chave] = { tipo: "novo", aguardando: false, draft: null }
                cleared.push(linha.chave)
            }
            continue
        }
        if (choice?.tipo !== "novo" || !choice.aguardando) continue
        if (!reading || reading.status === "processando") continue
        const existente = reading.existenteId ? produtos.find((item) => item.id === reading.existenteId) : undefined
        if (reading.status === "pronto" && existente) {
            updates[linha.chave] = { tipo: "existente", id: existente.id, quantidade: linha.item.quantidade, ...(reading.id ? { leituraId: reading.id } : {}) }
            notices[linha.chave] = `Já está na despensa: vinculado a ${existente.nome}`
        } else updates[linha.chave] = { tipo: "novo", aguardando: false, draft: reading.status === "pronto" && reading.item ? { ...reading.item } : null, leituraId: reading.status === "pronto" ? reading.id : null }
    }
    return Object.keys(updates).length ? { choices: { ...choices, ...updates }, notices, cleared } : null
}
