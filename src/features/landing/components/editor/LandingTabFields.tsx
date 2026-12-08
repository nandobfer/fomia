"use client"

import { FORM_GRID } from "@/components/ui/form-grid"
import { LANDING_LIMITS } from "../../constants"
import { LandingFeaturesField } from "./LandingFeaturesField"
import { LandingHighlightsField } from "./LandingHighlightsField"
import { LandingSectionsField } from "./LandingSectionsField"
import { LandingStepsField } from "./LandingStepsField"
import { LandingTextField as Field } from "./LandingTextField"
import type { LandingFormApi, LandingTab } from "./landing-form"

const { label, title, text, seoTitle, seoDescription } = LANDING_LIMITS

/** Campos de cada aba do rascunho. */
export function LandingTabFields({ form, tab, disabled }: { form: LandingFormApi; tab: LandingTab; disabled?: boolean }) {
    const props = { form, disabled }
    switch (tab) {
        case "secoes":
            return <LandingSectionsField {...props} />
        case "inicio":
            return (
                <div className="flex flex-col gap-4">
                    <Field {...props} name="conteudo.inicio.chamada" label="Sobretítulo" maxLength={title} />
                    <div className={FORM_GRID}>
                        <Field {...props} name="conteudo.inicio.titulo" label="Título" maxLength={title} />
                        <Field {...props} name="conteudo.inicio.destaque" label="Trecho em destaque (na cor primária)" maxLength={title} helperText="Aparece logo depois do título." />
                    </div>
                    <Field {...props} name="conteudo.inicio.subtitulo" label="Subtítulo" maxLength={text} multiline />
                    <LandingHighlightsField {...props} />
                </div>
            )
        case "recursos":
            return (
                <div className="flex flex-col gap-4">
                    <div className={FORM_GRID}>
                        <Field {...props} name="conteudo.recursos.rotuloMenu" label="Nome no menu do topo" maxLength={label} />
                        <Field {...props} name="conteudo.recursos.chamada" label="Sobretítulo" maxLength={title} />
                    </div>
                    <Field {...props} name="conteudo.recursos.titulo" label="Título" maxLength={title} />
                    <Field {...props} name="conteudo.recursos.descricao" label="Descrição" maxLength={text} multiline />
                    <LandingFeaturesField {...props} />
                </div>
            )
        case "passos":
            return (
                <div className="flex flex-col gap-4">
                    <div className={FORM_GRID}>
                        <Field {...props} name="conteudo.passos.rotuloMenu" label="Nome no menu do topo" maxLength={label} />
                        <Field {...props} name="conteudo.passos.chamada" label="Sobretítulo" maxLength={title} />
                    </div>
                    <Field {...props} name="conteudo.passos.titulo" label="Título" maxLength={title} />
                    <LandingStepsField {...props} />
                </div>
            )
        case "convite":
            return (
                <div className="flex flex-col gap-4">
                    <Field {...props} name="conteudo.convite.titulo" label="Título" maxLength={title} />
                    <Field {...props} name="conteudo.convite.texto" label="Texto" maxLength={text} multiline />
                </div>
            )
        case "rodape":
            return <Field {...props} name="conteudo.rodape.frase" label="Frase do rodapé" maxLength={text} multiline />
        case "botoes":
            return (
                <div className="flex flex-col gap-4">
                    <p className="text-xs text-muted-foreground">Só o texto muda: para onde cada botão leva continua o mesmo.</p>
                    <div className={FORM_GRID}>
                        <Field {...props} name="conteudo.botoes.comecar" label="Começar (sem sessão)" maxLength={label} helperText="Leva ao cadastro (ou à entrada, com o cadastro fechado)." />
                        <Field {...props} name="conteudo.botoes.entrar" label="Entrar (sem sessão)" maxLength={label} helperText="Leva à entrada." />
                        <Field {...props} name="conteudo.botoes.acessar" label="Acessar (com sessão)" maxLength={label} helperText="Leva ao início do app." />
                    </div>
                </div>
            )
        case "seo":
            return (
                <div className="flex flex-col gap-4">
                    <Field {...props} name="conteudo.seo.titulo" label="Título nos buscadores" maxLength={seoTitle} />
                    <Field {...props} name="conteudo.seo.descricao" label="Descrição nos buscadores" maxLength={seoDescription} multiline />
                </div>
            )
    }
}
