import { z } from "zod"
import { landingPublishSchemaFor } from "@nandobfer/integracoes/landing"
import { LANDING_LIMITS, LANDING_SECTION_IDS } from "./constants"
import { highlightsField, iconField, itemId, range, text } from "./schema-helpers"

/**
 * Conteúdo da página de apresentação (integração "Landing Page"): o mesmo schema no editor, na API e na leitura
 * pública. Cada publicação grava o conteúdo inteiro, validado aqui.
 */

const features = range("recurso(s)", LANDING_LIMITS.features)
const steps = range("passo(s)", LANDING_LIMITS.steps)

export const landingContentSchema = z.strictObject({
    seo: z.strictObject({
        titulo: text("o título nos buscadores", LANDING_LIMITS.seoTitle),
        descricao: text("a descrição nos buscadores", LANDING_LIMITS.seoDescription),
    }),
    botoes: z.strictObject({
        comecar: text("o texto do botão", LANDING_LIMITS.label),
        entrar: text("o texto do botão", LANDING_LIMITS.label),
        acessar: text("o texto do botão", LANDING_LIMITS.label),
    }),
    inicio: z.strictObject({
        chamada: text("o sobretítulo", LANDING_LIMITS.title),
        titulo: text("o título", LANDING_LIMITS.title),
        destaque: text("o trecho em destaque", LANDING_LIMITS.title),
        subtitulo: text("o subtítulo", LANDING_LIMITS.text),
        destaques: highlightsField,
    }),
    recursos: z.strictObject({
        rotuloMenu: text("o nome no menu", LANDING_LIMITS.label),
        chamada: text("o sobretítulo", LANDING_LIMITS.title),
        titulo: text("o título", LANDING_LIMITS.title),
        descricao: text("a descrição", LANDING_LIMITS.text),
        itens: z
            .array(
                z.strictObject({
                    id: itemId,
                    icone: iconField,
                    titulo: text("o título do recurso", LANDING_LIMITS.title),
                    texto: text("o texto do recurso", LANDING_LIMITS.text),
                }),
            )
            .min(...features.min)
            .max(...features.max),
    }),
    passos: z.strictObject({
        rotuloMenu: text("o nome no menu", LANDING_LIMITS.label),
        chamada: text("o sobretítulo", LANDING_LIMITS.title),
        titulo: text("o título", LANDING_LIMITS.title),
        itens: z
            .array(z.strictObject({ id: itemId, titulo: text("o título do passo", LANDING_LIMITS.title), texto: text("o texto do passo", LANDING_LIMITS.text) }))
            .min(...steps.min)
            .max(...steps.max),
    }),
    convite: z.strictObject({
        titulo: text("o título", LANDING_LIMITS.title),
        texto: text("o texto", LANDING_LIMITS.text),
    }),
    rodape: z.strictObject({
        frase: text("a frase do rodapé", LANDING_LIMITS.text),
    }),
    /** Ordem das seções do meio da página (a do array) e quais aparecem. Cada seção exatamente uma vez. */
    secoes: z
        .array(z.strictObject({ id: z.enum(LANDING_SECTION_IDS, { error: "Seção inválida" }), visivel: z.boolean({ error: "Informe se a seção aparece" }) }))
        .refine((list) => list.length === LANDING_SECTION_IDS.length && LANDING_SECTION_IDS.every((id) => list.some((section) => section.id === id)), "Cada seção precisa aparecer uma vez na ordem"),
    particulas: z.strictObject({
        /** Rede de linhas do início (e do convite final), sobre o fundo da página. */
        redeNoInicio: z.boolean({ error: "Informe se a rede aparece no início" }),
    }),
})

export type LandingContent = z.output<typeof landingContentSchema>

/** Publicação de uma nova versão (mesmo schema na tela e na API): o conteúdo inteiro e o resumo das mudanças. */
export const landingPublishSchema = landingPublishSchemaFor(landingContentSchema, LANDING_LIMITS.notes)
export type LandingPublishInput = z.input<typeof landingPublishSchema>
