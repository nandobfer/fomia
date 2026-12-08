import type { ReactNode } from "react"
import { Badge } from "@/components/ui/badge"
import { LANDING_SECTION_LABELS } from "../../constants"
import { landingContentSchema, type LandingContent } from "../../schemas"

function Block({ title, children }: { title: string; children: ReactNode }) {
    return (
        <section className="flex flex-col gap-1 border-t border-border pt-3 first:border-t-0 first:pt-0">
            <h3 className="text-sm font-medium">{title}</h3>
            <div className="flex flex-col gap-1 text-sm text-muted-foreground">{children}</div>
        </section>
    )
}

/** Leitura de uma versão (`Preview` do `landingClient`): seções na ordem, a rede de partículas e os textos de cada parte. */
export function LandingPreview({ content: raw }: { content: unknown }) {
    const parsed = landingContentSchema.safeParse(raw)
    if (!parsed.success) return <p className="text-sm text-muted-foreground">Conteúdo desta versão em formato antigo: publique uma nova versão para revisar.</p>
    const content: LandingContent = parsed.data
    return (
        <div className="flex flex-col gap-3" data-testid="landing-version-preview">
            <Block title="Seções">
                <ol className="flex flex-col gap-1">
                    {content.secoes.map((section, index) => (
                        <li key={section.id} className="flex items-center gap-2">
                            {index + 1}. {LANDING_SECTION_LABELS[section.id]}
                            <Badge variant={section.visivel ? "default" : "secondary"}>{section.visivel ? "Visível" : "Escondida"}</Badge>
                        </li>
                    ))}
                </ol>
                <p>Rede de partículas: {content.particulas.redeNoInicio ? "ligada" : "desligada"}</p>
            </Block>
            <Block title="Início">
                <p>{content.inicio.chamada}</p>
                <p className="text-foreground">
                    {content.inicio.titulo} <span className="text-primary">{content.inicio.destaque}</span>
                </p>
                <p>{content.inicio.subtitulo}</p>
                {content.inicio.destaques.length > 0 && <p>Destaques: {content.inicio.destaques.map((item) => item.texto).join(" · ")}</p>}
            </Block>
            <Block title={`Recursos (menu: ${content.recursos.rotuloMenu})`}>
                <p className="text-foreground">{content.recursos.titulo}</p>
                <p>{content.recursos.descricao}</p>
                <ul className="list-disc pl-5">
                    {content.recursos.itens.map((item) => (
                        <li key={item.id}>
                            <span className="text-foreground">{item.titulo}</span>: {item.texto}
                        </li>
                    ))}
                </ul>
            </Block>
            <Block title={`Como funciona (menu: ${content.passos.rotuloMenu})`}>
                <p className="text-foreground">{content.passos.titulo}</p>
                <ol className="list-decimal pl-5">
                    {content.passos.itens.map((item) => (
                        <li key={item.id}>
                            <span className="text-foreground">{item.titulo}</span>: {item.texto}
                        </li>
                    ))}
                </ol>
            </Block>
            <Block title="Convite final">
                <p className="text-foreground">{content.convite.titulo}</p>
                <p>{content.convite.texto}</p>
            </Block>
            <Block title="Rodapé, botões e buscadores">
                <p>{content.rodape.frase}</p>
                <p>
                    Botões: {content.botoes.comecar} · {content.botoes.entrar} · {content.botoes.acessar}
                </p>
                <p>
                    {content.seo.titulo} — {content.seo.descricao}
                </p>
            </Block>
        </div>
    )
}
