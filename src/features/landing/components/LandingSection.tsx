import type { ReactNode } from "react"
import { cn } from "@/lib/utils"
import { LANDING_CONTAINER } from "./landing-layout"
import { Reveal } from "./Reveal"

/** Seção com âncora (`id`), sobretítulo, título `h2` e descrição, que aparece ao rolar. */
export function LandingSection({ id, eyebrow, title, description, className, children }: { id: string; eyebrow: string; title: string; description?: string; className?: string; children: ReactNode }) {
    return (
        <section id={id} aria-labelledby={`${id}-titulo`} className={cn("relative scroll-mt-20 py-16 lg:py-24", className)}>
            <div className={cn(LANDING_CONTAINER, "relative")}>
                <Reveal className="mx-auto flex max-w-2xl flex-col items-center gap-3 text-center">
                    <p className="text-xs font-semibold uppercase tracking-widest text-primary">{eyebrow}</p>
                    <h2 id={`${id}-titulo`} className="text-3xl font-bold tracking-tight text-balance text-foreground sm:text-4xl">
                        {title}
                    </h2>
                    {description && <p className="text-lg text-pretty text-muted-foreground">{description}</p>}
                </Reveal>
                <div className="mt-12 lg:mt-16">{children}</div>
            </div>
        </section>
    )
}
