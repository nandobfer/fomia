import Link from "next/link"
import { APP_NAME } from "@/lib/app"
import type { ThemeLogos } from "@/lib/theme/assets"
import { cn } from "@/lib/utils"
import { SAFE_AREA_FOOTER_PB_12 } from "@/components/ui/safe-area"
import { ThemeLogo } from "@/features/theme/components/ThemeLogo"
import { LANDING_FIXED_TEXT } from "../content"
import { LANDING_CONTAINER } from "./landing-layout"

const link = "text-sm text-muted-foreground transition-colors hover:text-foreground"

/** Rodapé: marca, frase, "{app} · {ano}", termos de uso, política de privacidade e "Entrar" para quem não entrou. */
export function LandingFooter({ signedIn, tagline, signInLabel, logos }: { signedIn: boolean; tagline: string; signInLabel: string; logos: ThemeLogos }) {
    return (
        <footer className={cn("relative border-t border-border pt-12", SAFE_AREA_FOOTER_PB_12)} data-testid="landing-footer">
            <div className={cn(LANDING_CONTAINER, "flex flex-col gap-8 md:flex-row md:items-center md:justify-between")}>
                <div className="flex flex-col gap-2">
                    <Link href="/" className="self-start">
                        <ThemeLogo logos={logos} className="h-6" />
                    </Link>
                    <p className="text-sm text-muted-foreground">{tagline}</p>
                    {/* O ano do servidor e o do navegador só divergem na virada do ano: sem aviso de hidratação. */}
                    <p suppressHydrationWarning className="text-xs text-muted-foreground/70">
                        {APP_NAME} · {new Date().getFullYear()}
                    </p>
                </div>
                <nav aria-label="Rodapé" className="flex flex-wrap gap-x-8 gap-y-2">
                    <Link href="/termos" className={link}>
                        {LANDING_FIXED_TEXT.terms}
                    </Link>
                    <Link href="/privacidade" className={link}>
                        {LANDING_FIXED_TEXT.privacy}
                    </Link>
                    {!signedIn && (
                        <Link href="/sign-in" className={link}>
                            {signInLabel}
                        </Link>
                    )}
                </nav>
            </div>
        </footer>
    )
}
