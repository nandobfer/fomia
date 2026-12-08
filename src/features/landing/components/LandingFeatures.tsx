import { Card } from "@/components/ui/card"
import type { LandingContent } from "../schemas"
import { LANDING_ICONS } from "./landing-icons"
import { LandingSection } from "./LandingSection"
import { RevealItem, RevealList } from "./Reveal"

/** Recursos: um bloco por benefício, com ícone, título e uma frase. */
export function LandingFeatures({ content }: { content: LandingContent["recursos"] }) {
    return (
        <LandingSection id="recursos" eyebrow={content.chamada} title={content.titulo} description={content.descricao}>
            <RevealList className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3" label="Recursos">
                {content.itens.map((item) => {
                    const Icon = LANDING_ICONS[item.icone]
                    return (
                        <RevealItem key={item.id} className="h-full">
                            <Card className="flex h-full flex-col gap-3 bg-card/70 p-6 backdrop-blur-sm">
                                <span aria-hidden className="inline-flex h-12 w-12 items-center justify-center rounded-lg bg-primary/15 text-primary">
                                    <Icon className="h-6 w-6" />
                                </span>
                                <h3 className="text-lg font-semibold text-foreground">{item.titulo}</h3>
                                <p className="text-sm text-muted-foreground">{item.texto}</p>
                            </Card>
                        </RevealItem>
                    )
                })}
            </RevealList>
        </LandingSection>
    )
}
