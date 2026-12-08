import { describe, expect, it } from "vitest"
import { integrationsRegistry } from "@/features/integrations/registry/definitions"
import { APP_SERVER_ADAPTERS } from "@/features/integrations/registry/server"

const REQUIRED = ["auth", "perfix", "tema", "termos", "landing", "pusher", "smtp", "storage_s3", "gotenberg", "internal_api", "crons", "ai_providers", "ai", "engramind", "exa", "fx_ptax", "models_dev"]

describe("registro das integrações do app", () => {
    it("tem todos os módulos do bootstrap", () => {
        for (const id of REQUIRED) expect(integrationsRegistry.get(id), id).toBeDefined()
    })

    it("cada integração fixa tem adaptador de servidor", () => {
        const withServer = new Set(APP_SERVER_ADAPTERS.map((adapter) => adapter.id))
        for (const id of REQUIRED) expect(withServer.has(id), id).toBe(true)
    })

    it("a rotina das pendências do Engramind está declarada em Crons", () => {
        const crons = integrationsRegistry.get("crons")!
        const jobs = (crons.publicFields.find((field) => field.key === "jobs")?.defaultValue ?? []) as { id: string }[]
        expect(jobs.map((job) => job.id)).toContain("engramind-entregar-pendencias")
    })
})
