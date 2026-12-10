import { afterEach, describe, expect, it, vi } from "vitest"
import { AxiosError, AxiosHeaders, type InternalAxiosRequestConfig } from "axios"
import { api, apiErrorMessage, NETWORK_ERROR_MESSAGE, OFFLINE_ERROR_MESSAGE } from "@/lib/api"

/**
 * Cliente HTTP do navegador (`@/lib/api`): objetos saem como JSON e `FormData` sai intacto (multipart). Um
 * `Content-Type: application/json` fixo na instância fazia o axios converter o `FormData` em JSON (`{"file":{}}`) e o
 * upload de logos do Tema falhava com `Envie o arquivo no campo "file"` (MON-3).
 */

/** Envia pelo `api` real e devolve a requisição que sairia para a rede (adapter de captura, sem rede). */
async function sent(data: unknown): Promise<InternalAxiosRequestConfig> {
    let captured: InternalAxiosRequestConfig | undefined
    await api.post("/x", data, {
        adapter: async (config) => {
            captured = config
            return { data: {}, status: 200, statusText: "OK", headers: {}, config }
        },
    })
    if (!captured) throw new Error("requisição não capturada")
    return captured
}

describe("cliente HTTP do app", () => {
    it("FormData com arquivo segue como FormData, com o arquivo no campo file", async () => {
        const form = new FormData()
        form.append("file", new File([new Uint8Array([137, 80, 78, 71])], "logo.png", { type: "image/png" }))
        const config = await sent(form)
        expect(config.data).toBeInstanceOf(FormData)
        const file = (config.data as FormData).get("file")
        expect(file).toBeInstanceOf(File)
        expect((file as File).name).toBe("logo.png")
        expect(String(config.headers.getContentType() ?? "")).not.toContain("application/json")
    })

    it("objeto continua saindo como JSON", async () => {
        const config = await sent({ nome: "Ana" })
        expect(config.data).toBe('{"nome":"Ana"}')
        expect(String(config.headers.getContentType())).toContain("application/json")
    })
})

/** Aviso de conexão nas ações (FOM-9): sem resposta do servidor, uma mensagem clara no lugar do texto genérico. */
describe("apiErrorMessage sem conexão", () => {
    afterEach(() => vi.unstubAllGlobals())
    const config = { headers: new AxiosHeaders() } as InternalAxiosRequestConfig
    const noResponse = (code: string) => new AxiosError("Network Error", code, config)

    it("aparelho offline: sem conexão com a internet", () => {
        vi.stubGlobal("navigator", { onLine: false })
        expect(apiErrorMessage(noResponse("ERR_NETWORK"), "Não foi possível salvar.")).toBe(OFFLINE_ERROR_MESSAGE)
    })

    it("aparelho conectado, sem resposta: não foi possível falar com o FomIA", () => {
        vi.stubGlobal("navigator", { onLine: true })
        expect(apiErrorMessage(noResponse("ERR_NETWORK"))).toBe(NETWORK_ERROR_MESSAGE)
        expect(apiErrorMessage(noResponse("ECONNABORTED"))).toBe(NETWORK_ERROR_MESSAGE)
    })

    it("cancelamento e erro da API mantêm as mensagens de antes", () => {
        vi.stubGlobal("navigator", { onLine: false })
        expect(apiErrorMessage(noResponse("ERR_CANCELED"), "genérico")).toBe("genérico")
        const withResponse = new AxiosError("Bad", "ERR_BAD_REQUEST", config, null, { data: { error: "Item não encontrado" }, status: 404, statusText: "", headers: {}, config })
        expect(apiErrorMessage(withResponse, "genérico")).toBe("Item não encontrado")
        expect(apiErrorMessage(new Error("x"), "genérico")).toBe("genérico")
    })
})
