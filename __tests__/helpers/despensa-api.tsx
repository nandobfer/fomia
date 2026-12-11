import type { ReactNode } from "react"
import { vi } from "vitest"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { EMPTY_NUTRITION, type ReviewItem } from "@/features/despensa/schemas"
import type { PantryDeparaResultDto, PantryItemDto, PantryItemPhotoDto, PantrySubmissionDto, PantrySubmissionEventDto } from "@/features/despensa/types"

/** Respostas da API da despensa para os testes de tela (o axios do projeto é trocado por este roteador). */

export interface FakeApiState {
    submission: PantrySubmissionDto | null
    available: boolean
    items: PantryItemDto[]
    categories: string[]
    calls: { method: string; url: string; body?: unknown }[]
    /** O GET do envio falha (rede fora). */
    failSubmission: boolean
    /** Segura o upload de fotos até o teste liberar. */
    uploadGate: Promise<void>
    /** Erro das rotas de foto do item (`POST`/`DELETE /despensa/itens/{id}/fotos`); `null` = respondem bem. */
    itemPhotoError: unknown
    /** Segura a leitura da lista (`GET /despensa/itens`) até o teste liberar. */
    listGate: Promise<void>
    /** Erro do `POST /despensa/envio/depara/concluir`; `null` = responde bem. */
    deparaError: unknown
    /** Resposta do `POST /despensa/envio/depara/ler` (o envio com a leitura em andamento). */
    deparaReadResponse: PantrySubmissionDto | null
    /** Resposta do `GET /despensa/envio/gravado` (a confirmação do gravado direto, sem Pusher). */
    saveReceipt: PantrySubmissionEventDto | null
    /** Quantas consultas seguidas da confirmação falham (503) antes de responder. */
    saveReceiptFailures: number
    /** Segura a resposta da confirmação até ser resolvida. */
    saveReceiptGate: Promise<void>
}

export const fakeApiState: FakeApiState = { submission: null, available: true, items: [], categories: [], calls: [], failSubmission: false, uploadGate: Promise.resolve(), itemPhotoError: null, listGate: Promise.resolve(), deparaError: null, deparaReadResponse: null, saveReceipt: null, saveReceiptFailures: 0, saveReceiptGate: Promise.resolve() }

const ok = (data: unknown) => ({ data: { success: true, data } })

/** Fotos do item a partir dos ids, na ordem: a primeira é a capa (sem marcação explícita). */
export const itemPhotos = (fotos: readonly (string | PantryItemPhotoDto)[]): PantryItemPhotoDto[] => {
    const rows = fotos.map((foto) => (typeof foto === "string" ? { id: foto, capa: false } : foto))
    const index = Math.max(0, rows.findIndex((foto) => foto.capa))
    return rows.map((foto, position) => ({ ...foto, capa: position === index }))
}

/** Grava as fotos num objeto NOVO (como o servidor): a cópia que a tela guardou não muda por baixo dela. */
function replaceItemPhotos(id: string, change: (fotos: string[]) => string[]): PantryItemDto {
    const current = fakeApiState.items.find((row) => row.id === id)!
    const next = { ...current, fotos: itemPhotos(change(current.fotos.map((foto) => foto.id))), versao: current.versao + 1 }
    fakeApiState.items = fakeApiState.items.map((row) => (row.id === id ? next : row))
    return next
}

export const fakeApi = {
    get: vi.fn(async (url: string, config?: { params?: Record<string, unknown> }) => {
        fakeApiState.calls.push({ method: "get", url, ...(config?.params ? { body: config.params } : {}) })
        if (url === "/despensa/envio/gravado") {
            await fakeApiState.saveReceiptGate
            if (fakeApiState.saveReceiptFailures > 0) {
                fakeApiState.saveReceiptFailures -= 1
                throw Object.assign(new Error("503"), { isAxiosError: true, response: { status: 503, data: { success: false, error: "Indisponível" } } })
            }
            return ok(fakeApiState.saveReceipt)
        }
        if (url.startsWith("/despensa/envio")) {
            if (fakeApiState.failSubmission) throw new Error("Rede fora")
            return ok(fakeApiState.submission)
        }
        if (url.startsWith("/despensa/agente/disponibilidade")) return ok({ disponivel: fakeApiState.available })
        if (url.startsWith("/despensa/itens?codigo=")) {
            const codigo = new URLSearchParams(url.split("?")[1]).get("codigo")
            return ok(fakeApiState.items.filter((item) => item.codigoBarras === codigo))
        }
        if (url.startsWith("/despensa/itens")) {
            await fakeApiState.listGate
            return ok(fakeApiState.items)
        }
        if (url.startsWith("/despensa/categorias")) return ok(fakeApiState.categories)
        throw new Error(`GET ${url} sem resposta no teste`)
    }),
    post: vi.fn(async (url: string, body?: unknown) => {
        fakeApiState.calls.push({ method: "post", url, body })
        if (url === "/despensa/envio/ler") return ok({ ...fakeApiState.submission, status: "processando" })
        if (url === "/despensa/envio/salvar") return ok({ criados: 1, somados: 0 })
        if (url === "/despensa/envio") return ok(fakeApiState.submission ?? submissionDto({ revisao: 0 }))
        if (url === "/despensa/envio/depara/ler") return ok(fakeApiState.deparaReadResponse ?? fakeApiState.submission)
        if (url === "/despensa/envio/depara/concluir") {
            if (fakeApiState.deparaError) throw fakeApiState.deparaError
            const result: PantryDeparaResultDto = { vinculados: 1, criados: 0, ignorados: 0, fotosDescartadas: 0 }
            return ok(result)
        }
        if (url === "/despensa/envio/fotos") {
            await fakeApiState.uploadGate
            return ok(fakeApiState.submission)
        }
        // Foto do item: a nova (`nova-N`) vira a capa.
        const itemPhoto = url.match(/^\/despensa\/itens\/([^/]+)\/fotos$/)
        if (itemPhoto) {
            await fakeApiState.uploadGate
            if (fakeApiState.itemPhotoError) throw fakeApiState.itemPhotoError
            return ok(replaceItemPhotos(itemPhoto[1]!, (fotos) => [`nova-${fakeApiState.calls.length}`, ...fotos]))
        }
        return ok(null)
    }),
    patch: vi.fn(async (url: string, body?: unknown) => {
        fakeApiState.calls.push({ method: "patch", url, body })
        return ok(null)
    }),
    put: vi.fn(async (url: string, body?: unknown) => {
        fakeApiState.calls.push({ method: "put", url, body })
        const cover = url.match(/^\/despensa\/itens\/([^/]+)\/capa$/)
        if (cover) {
            if (fakeApiState.itemPhotoError) throw fakeApiState.itemPhotoError
            const { fotoId } = body as { fotoId: string }
            const current = fakeApiState.items.find((row) => row.id === cover[1])!
            const next = { ...current, fotos: current.fotos.map((foto) => ({ ...foto, capa: foto.id === fotoId })), versao: current.versao + 1 }
            fakeApiState.items = fakeApiState.items.map((row) => (row.id === next.id ? next : row))
            return ok(next)
        }
        return ok(null)
    }),
    delete: vi.fn(async (url: string) => {
        fakeApiState.calls.push({ method: "delete", url })
        const itemPhoto = url.match(/^\/despensa\/itens\/([^/]+)\/fotos\/([^/]+)$/)
        if (itemPhoto) {
            if (fakeApiState.itemPhotoError) throw fakeApiState.itemPhotoError
            return ok(replaceItemPhotos(itemPhoto[1]!, (fotos) => fotos.filter((foto) => foto !== itemPhoto[2])))
        }
        return ok(null)
    }),
}

export function resetFakeApi() {
    Object.assign(fakeApiState, { submission: null, available: true, items: [], categories: [], calls: [], failSubmission: false, uploadGate: Promise.resolve(), itemPhotoError: null, listGate: Promise.resolve(), deparaError: null, deparaReadResponse: null, saveReceipt: null, saveReceiptFailures: 0, saveReceiptGate: Promise.resolve() })
}

export function withQuery(children: ReactNode, client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })) {
    return <QueryClientProvider client={client}>{children}</QueryClientProvider>
}

export const reviewItem = (overrides: Partial<ReviewItem> = {}): ReviewItem => ({
    chave: crypto.randomUUID(),
    nome: "Arroz",
    quantidade: 1,
    embalagem: "pacote",
    conteudoValor: 500,
    conteudoUnidade: "g",
    categorias: [],
    marca: null,
    codigoBarras: null,
    nutricional: { ...EMPTY_NUTRITION },
    nutricionalExtra: [],
    fotos: [],
    foraDaNota: false,
    validade: null,
    ...overrides,
})

/** Item salvo; `fotos` aceita só os ids (a primeira vira a capa). */
export const pantryItem = ({ fotos = [], ...overrides }: Partial<Omit<PantryItemDto, "fotos">> & { fotos?: readonly (string | PantryItemPhotoDto)[] } = {}): PantryItemDto => ({
    id: crypto.randomUUID(),
    nome: "Arroz",
    quantidade: 2,
    embalagem: "pacote",
    conteudoValor: 5,
    conteudoUnidade: "kg",
    categorias: [],
    marca: null,
    codigoBarras: null,
    validade: null,
    nomesNota: [],
    nutricional: { ...EMPTY_NUTRITION },
    nutricionalExtra: [],
    versao: 0,
    updatedAt: new Date().toISOString(),
    ...overrides,
    fotos: itemPhotos(fotos),
})

export const submissionDto = (overrides: Partial<PantrySubmissionDto> = {}): PantrySubmissionDto => ({ id: "s1", revisao: 3, status: "rascunho", modo: null, texto: "", fotos: [], propostas: [], linhasNota: [], deparaLeituras: [], semItens: false, erro: null, ...overrides })
