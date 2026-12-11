import type { ReactNode } from "react"
import { vi } from "vitest"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { EMPTY_NUTRITION, type ReviewItem } from "@/features/despensa/schemas"
import type { PantryItemDto, PantrySubmissionDto } from "@/features/despensa/types"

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
    /** Resposta de `GET /despensa/camera` (reconhecimento da câmera da foto). */
    cameraVision: { model: string } | null
    /** Erro das rotas de foto do item (`POST`/`DELETE /despensa/itens/{id}/fotos`); `null` = respondem bem. */
    itemPhotoError: unknown
    /** Segura a leitura da lista (`GET /despensa/itens`) até o teste liberar. */
    listGate: Promise<void>
}

export const fakeApiState: FakeApiState = { submission: null, available: true, items: [], categories: [], calls: [], failSubmission: false, uploadGate: Promise.resolve(), cameraVision: null, itemPhotoError: null, listGate: Promise.resolve() }

const ok = (data: unknown) => ({ data: { success: true, data } })

/** Grava as fotos num objeto NOVO (como o servidor): a cópia que a tela guardou não muda por baixo dela. */
function replaceItemPhotos(id: string, change: (fotos: string[]) => string[]): PantryItemDto {
    const current = fakeApiState.items.find((row) => row.id === id)!
    const next = { ...current, fotos: change(current.fotos), versao: current.versao + 1 }
    fakeApiState.items = fakeApiState.items.map((row) => (row.id === id ? next : row))
    return next
}

export const fakeApi = {
    get: vi.fn(async (url: string) => {
        fakeApiState.calls.push({ method: "get", url })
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
        if (url === "/despensa/camera") return ok({ vision: fakeApiState.cameraVision })
        throw new Error(`GET ${url} sem resposta no teste`)
    }),
    post: vi.fn(async (url: string, body?: unknown) => {
        fakeApiState.calls.push({ method: "post", url, body })
        if (url === "/despensa/envio/ler") return ok({ ...fakeApiState.submission, status: "processando" })
        if (url === "/despensa/envio/salvar") return ok({ criados: 1, somados: 0 })
        if (url === "/despensa/envio") return ok(fakeApiState.submission ?? { id: "s1", revisao: 0, status: "rascunho", texto: "", fotos: [], propostas: [], semItens: false, erro: null, escaneado: null })
        if (url.endsWith("/adicionar")) {
            const id = url.split("/")[3]
            const item = fakeApiState.items.find((row) => row.id === id)
            if (!item) throw Object.assign(new Error("404"), { isAxiosError: true, response: { status: 404, data: { success: false, error: "Item não encontrado" } } })
            const { embalagens } = body as { embalagens: number }
            item.quantidade += embalagens
            return ok(item)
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
    Object.assign(fakeApiState, { submission: null, available: true, items: [], categories: [], calls: [], failSubmission: false, uploadGate: Promise.resolve(), cameraVision: null, itemPhotoError: null, listGate: Promise.resolve() })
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
    ...overrides,
})

export const pantryItem = (overrides: Partial<PantryItemDto> = {}): PantryItemDto => ({
    id: crypto.randomUUID(),
    nome: "Arroz",
    quantidade: 2,
    embalagem: "pacote",
    conteudoValor: 5,
    conteudoUnidade: "kg",
    categorias: [],
    marca: null,
    codigoBarras: null,
    nutricional: { ...EMPTY_NUTRITION },
    nutricionalExtra: [],
    fotos: [],
    versao: 0,
    updatedAt: new Date().toISOString(),
    ...overrides,
})

export const submissionDto = (overrides: Partial<PantrySubmissionDto> = {}): PantrySubmissionDto => ({ id: "s1", revisao: 3, status: "rascunho", texto: "", fotos: [], propostas: [], semItens: false, erro: null, escaneado: null, ...overrides })
