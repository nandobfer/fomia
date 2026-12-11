import { ClipboardCheck } from "lucide-react"
import { TextSwap } from "@/components/motion/PresenceSwap"

const REVIEW_DESCRIPTION = "Confira o que a IA leu. Edite ou remova o que precisar e salve tudo de uma vez."

/**
 * Topo da conferência (e do depara da nota): título, descrição e o resumo de progresso ("N itens · M incompletos"), que
 * troca com `TextSwap`.
 */
export function ReviewHeader({ summary, hasIssues, title = "Conferência", description = REVIEW_DESCRIPTION }: { summary: string; hasIssues: boolean; title?: string; description?: string }) {
    return (
        <header className="flex flex-col gap-1">
            <h1 className="flex items-center gap-2 text-lg font-semibold md:text-2xl">
                <ClipboardCheck className="h-5 w-5 text-primary md:h-6 md:w-6" aria-hidden />
                {title}
            </h1>
            <p className="text-sm text-muted-foreground">{description}</p>
            {/* A região `status` fica; só o texto troca (sem números intermediários lidos em voz alta). */}
            <p className={hasIssues ? "text-sm font-medium text-destructive motion-safe:transition-colors" : "text-sm font-medium text-foreground motion-safe:transition-colors"} role="status" data-testid="review-summary">
                <TextSwap value={summary} />
            </p>
        </header>
    )
}
