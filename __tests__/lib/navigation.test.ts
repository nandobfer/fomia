import { describe, expect, it } from "vitest"
import { visibleNav } from "@/features/layout/navigation"
import { isNavGroup, type NavEntryDef } from "@/features/layout/types"

const hrefs = (entries: readonly NavEntryDef[]): string[] => entries.flatMap((entry) => (isNavGroup(entry) ? entry.items.map((item) => item.href) : [entry.href]))

describe("menu pelas permissões", () => {
    it("sem permissões mostra só o início (o grupo vazio some)", () => {
        expect(hrefs(visibleNav([])[0]!.items)).toEqual(["/inicio"])
    })

    it("mostra só o que a permissão alcança", () => {
        expect(hrefs(visibleNav(["users.view"])[0]!.items)).toEqual(["/inicio", "/administracao/usuarios"])
    })

    it("a permissão da despensa mostra a Minha despensa", () => {
        expect(hrefs(visibleNav(["pantry.use"])[0]!.items)).toEqual(["/inicio", "/minha-despensa"])
    })

    it("o coringa mostra tudo", () => {
        expect(hrefs(visibleNav(["*"])[0]!.items)).toEqual(["/inicio", "/minha-despensa", "/integracoes", "/administracao/usuarios", "/administracao/perfis", "/administracao/auditoria"])
    })
})
