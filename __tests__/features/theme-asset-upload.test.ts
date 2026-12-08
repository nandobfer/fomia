import { beforeEach, describe, expect, it, vi } from "vitest"
import type { InternalAxiosRequestConfig } from "axios"

/**
 * Upload de arquivo de marca pela integração Tema (MON-3), do cliente HTTP do app até a rota da lib: o `FormData` montado
 * pelo card sai pelo `api` real, vira a requisição que chega em `POST /api/integrations/tema/assets/:asset` e passa
 * pela rota real da `@nandobfer/integracoes` com as injeções reais do app (`TEMA_MODULE_OPTIONS`). Só o banco, o
 * storage e o Pusher são dublados.
 */

type StoredDoc = { primaria: string | null; version: number; assets: Record<string, unknown> }
let themeDoc: StoredDoc | null = null
const uploadFile = vi.fn<(key: string, body: Buffer, type: string) => Promise<void>>(async () => undefined)

vi.mock("@/lib/db", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@/lib/db")>()),
    dbConnect: vi.fn(async () => undefined),
    recordAudit: vi.fn(async () => undefined),
}))
vi.mock("@/lib/db/models/Theme", () => ({
    THEME_ID: "global",
    Theme: {
        findById: () => ({ lean: async () => themeDoc }),
        updateOne: async (_filter: unknown, update: { $set: Record<string, unknown> }) => {
            const doc: StoredDoc = themeDoc ?? { primaria: null, version: 0, assets: {} }
            for (const [path, value] of Object.entries(update.$set)) {
                if (path.startsWith("assets.")) doc.assets[path.slice("assets.".length)] = value
            }
            themeDoc = doc
            return { matchedCount: 1, upsertedCount: 0 }
        },
    },
}))
vi.mock("@nandobfer/integracoes/storage-s3/server", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@nandobfer/integracoes/storage-s3/server")>()),
    uploadFile: (key: string, body: Buffer, type: string) => uploadFile(key, body, type),
    deleteFile: vi.fn(async () => undefined),
    headFile: vi.fn(async () => undefined),
}))
vi.mock("@/lib/pusher/channels", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@/lib/pusher/channels")>()),
    publishAppEvent: vi.fn(async () => undefined),
}))

await import("@/lib/integrations/runtime")
const { api } = await import("@/lib/api")
const { TEMA_ROUTES } = await import("@nandobfer/integracoes/tema/server")

const uploadRoute = TEMA_ROUTES.find((route) => route.method === "POST" && route.path === "tema/assets/:asset")!

/**
 * Envia o `FormData` pelo `api` do app (o mesmo que o card do Tema recebe) e entrega à rota da lib a requisição que
 * sairia do navegador. Como no adapter do navegador, o `Content-Type` de um `FormData` fica com o próprio `Request`
 * (multipart com boundary); qualquer outro corpo segue com o cabeçalho que o axios definiu.
 */
async function postAsset(asset: string, form: FormData) {
    let captured: InternalAxiosRequestConfig | undefined
    await api.post(`/integrations/tema/assets/${asset}`, form, {
        adapter: async (config) => {
            captured = config
            return { data: {}, status: 200, statusText: "OK", headers: {}, config }
        },
    })
    const config = captured!
    const headers: Record<string, string> = {}
    if (!(config.data instanceof FormData)) headers["content-type"] = String(config.headers.getContentType())
    const request = new Request(`http://localhost/api/integrations/tema/assets/${asset}`, { method: "POST", body: config.data as BodyInit, headers })
    const response = await uploadRoute.handler({ params: { asset }, actor: { id: "user-1" }, request })
    return { status: response.status, body: (await response.json()) as { success: boolean; error?: string; code?: string; data?: { assets: Record<string, { personalizado: boolean }> } } }
}

function formWith(file?: File) {
    const form = new FormData()
    if (file) form.append("file", file)
    return form
}

const image = (name: string, type: string, size = 4) => new File([new Uint8Array(size).fill(1)], name, { type })

describe("upload de arquivo de marca do Tema", () => {
    beforeEach(() => {
        themeDoc = null
        uploadFile.mockClear()
    })

    it.each([
        ["logo.png", "image/png", "png"],
        ["logo.jpg", "image/jpeg", "jpg"],
    ])("grava %s no storage e o tema passa a usar o arquivo", async (name, type, extension) => {
        const { status, body } = await postAsset("logo", formWith(image(name, type)))
        expect(body.error).toBeUndefined()
        expect(status).toBe(200)
        expect(uploadFile).toHaveBeenCalledTimes(1)
        const [key, buffer, contentType] = uploadFile.mock.calls[0]
        expect(key).toMatch(new RegExp(`^brand/logo-\\d+\\.${extension}$`))
        expect(buffer.length).toBe(4)
        expect(contentType).toBe(type)
        expect(body.data?.assets.logo.personalizado).toBe(true)
    })

    it("formato não aceito: mensagem clara do formato, sem gravar", async () => {
        const { status, body } = await postAsset("logo", formWith(image("logo.gif", "image/gif")))
        expect(status).toBe(400)
        expect(body.error).toBe("Formato não suportado: envie PNG, JPG, SVG ou WEBP")
        expect(uploadFile).not.toHaveBeenCalled()
    })

    it("arquivo acima de 1 MB: mensagem clara do tamanho, sem gravar", async () => {
        const { status, body } = await postAsset("logo", formWith(image("logo.png", "image/png", 1024 * 1024 + 1)))
        expect(status).toBe(400)
        expect(body.error).toBe("Logo: o arquivo deve ter no máximo 1 MB")
        expect(uploadFile).not.toHaveBeenCalled()
    })

    it("sem arquivo no formulário: continua MISSING_FILE", async () => {
        const { status, body } = await postAsset("logo", formWith())
        expect(status).toBe(400)
        expect(body.code).toBe("MISSING_FILE")
        expect(uploadFile).not.toHaveBeenCalled()
    })
})
