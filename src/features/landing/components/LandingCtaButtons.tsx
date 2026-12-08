import Link from "next/link"
import { ArrowRight } from "lucide-react"
import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"
import type { LandingCtas } from "../utils/landing-cta"

/**
 * Botões de acordo com a sessão (`landingCtas`): o principal na primária; "Entrar" ao lado, só para quem não entrou.
 * `stack` empilha em largura total (celular e menu).
 */
export function LandingCtaButtons({ ctas, size = "lg", stack = false, onNavigate, className }: { ctas: LandingCtas; size?: "default" | "lg"; stack?: boolean; onNavigate?: () => void; className?: string }) {
    return (
        <div className={cn("flex gap-3", stack ? "flex-col" : "flex-col sm:flex-row sm:flex-wrap", className)}>
            <Button asChild size={size} className={cn("shadow-[0_0_30px_-8px_var(--primary)] hover:brightness-110", stack && "w-full")}>
                <Link href={ctas.primary.href} onClick={onNavigate}>
                    {ctas.primary.label}
                    <ArrowRight aria-hidden className="h-4 w-4" />
                </Link>
            </Button>
            {ctas.secondary && (
                <Button asChild size={size} variant="outline" className={cn("bg-transparent", stack && "w-full")}>
                    <Link href={ctas.secondary.href} onClick={onNavigate}>
                        {ctas.secondary.label}
                    </Link>
                </Button>
            )}
        </div>
    )
}
