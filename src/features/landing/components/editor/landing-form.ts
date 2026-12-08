import type { FieldErrors, FieldPath, UseFormReturn } from "react-hook-form"
import type { LandingPublishInput } from "../../schemas"

/** Formulário do rascunho da próxima versão da página de apresentação (o do `LandingDraftEditor` da lib). */
export type LandingForm = LandingPublishInput
export type LandingFormApi = UseFormReturn<LandingForm>

export const LANDING_TABS = [
    { value: "secoes", label: "Seções" },
    { value: "inicio", label: "Início" },
    { value: "recursos", label: "Recursos" },
    { value: "passos", label: "Como funciona" },
    { value: "convite", label: "Convite final" },
    { value: "rodape", label: "Rodapé" },
    { value: "botoes", label: "Botões" },
    { value: "seo", label: "Buscadores" },
] as const

export type LandingTab = (typeof LANDING_TABS)[number]["value"]

const TAB_OF_FIELD: Record<string, LandingTab> = {
    secoes: "secoes",
    particulas: "secoes",
    inicio: "inicio",
    recursos: "recursos",
    passos: "passos",
    convite: "convite",
    rodape: "rodape",
    botoes: "botoes",
    seo: "seo",
}

/** Abas com erro, na ordem das abas. */
export function landingErrorTabs(errors: FieldErrors<LandingForm>): LandingTab[] {
    const conteudo = (errors.conteudo ?? {}) as Record<string, unknown>
    const tabs = new Set(Object.keys(conteudo).map((key) => TAB_OF_FIELD[key]))
    return LANDING_TABS.map((tab) => tab.value).filter((tab) => tabs.has(tab))
}

export type LandingListPath = "conteudo.inicio.destaques" | "conteudo.recursos.itens" | "conteudo.passos.itens"

/** Caminho de um campo de um item de lista (`<lista>.<índice>.<campo>`). */
export const landingPath = (list: LandingListPath, index: number, field: string) => `${list}.${index}.${field}` as FieldPath<LandingForm>

/** Id de um item novo (o `crypto.randomUUID` não existe fora de HTTPS, como num acesso por IP). */
export const newLandingItemId = (prefix: string) => `${prefix}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`
