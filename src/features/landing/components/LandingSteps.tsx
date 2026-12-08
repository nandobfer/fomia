import type { LandingContent } from "../schemas"
import { LandingSection } from "./LandingSection"
import { RevealItem, RevealList } from "./Reveal"

/** Como funciona: passos numerados, na ordem publicada. */
export function LandingSteps({ content }: { content: LandingContent["passos"] }) {
    return (
        <LandingSection id="como-funciona" eyebrow={content.chamada} title={content.titulo}>
            <RevealList as="ol" className="grid gap-8 md:grid-cols-3" label="Passos">
                {content.itens.map((step, index) => (
                    <RevealItem key={step.id} className="flex flex-col items-center gap-3 text-center">
                        <span aria-hidden className="inline-flex h-12 w-12 items-center justify-center rounded-full bg-primary text-lg font-semibold text-primary-foreground">
                            {index + 1}
                        </span>
                        <h3 className="text-lg font-semibold text-foreground">{step.titulo}</h3>
                        <p className="max-w-xs text-sm text-muted-foreground">{step.texto}</p>
                    </RevealItem>
                ))}
            </RevealList>
        </LandingSection>
    )
}
