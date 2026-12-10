"use client"

import { useState } from "react"
import Link from "next/link"
import { AnimatePresence, motion, useMotionValueEvent, useScroll } from "framer-motion"
import { Menu, X } from "lucide-react"
import { Button } from "@/components/ui/button"
import { ThemeModeToggle } from "@nandobfer/integracoes/tema/react"
import type { ThemeLogos } from "@/lib/theme/assets"
import { cn } from "@/lib/utils"
import { ThemeLogo } from "@/features/theme/components/ThemeLogo"
import { InstallAppButton } from "@/features/pwa/install/InstallAppButton"
import type { LandingNavItem } from "../utils/landing-sections"
import type { LandingCtas } from "../utils/landing-cta"
import { LandingCtaButtons } from "./LandingCtaButtons"
import { LANDING_CONTAINER_SAFE } from "./landing-layout"

/** Altura máxima do menu do celular: a janela menos a barra do topo (`h-16`) e a área segura de cima. */
const MOBILE_MENU_MAX_HEIGHT = "calc(100dvh - 4rem - env(safe-area-inset-top, 0px))"

/**
 * Topo fixo: transparente sobre o início e com fundo ao rolar. Âncoras das seções visíveis (na ordem publicada) e os
 * botões da sessão; no celular, um menu que fecha ao escolher um destino.
 */
export function LandingHeader({ ctas, nav, logos }: { ctas: LandingCtas; nav: LandingNavItem[]; logos: ThemeLogos }) {
    const { scrollY } = useScroll()
    const [scrolled, setScrolled] = useState(false)
    const [open, setOpen] = useState(false)
    useMotionValueEvent(scrollY, "change", (value) => setScrolled(value > 8))
    const close = () => setOpen(false)

    return (
        <header
            className={cn("fixed inset-x-0 top-0 z-40 border-b pt-[env(safe-area-inset-top)] transition-colors duration-200", scrolled || open ? "border-border bg-background/90 backdrop-blur-md" : "border-transparent bg-transparent")}
            data-testid="landing-header"
        >
            <div className={cn(LANDING_CONTAINER_SAFE, "flex h-16 items-center justify-between gap-6")} data-testid="landing-header-bar">
                <Link href="/" onClick={close} className="shrink-0">
                    <ThemeLogo logos={logos} className="h-8" />
                </Link>
                <nav aria-label="Seções" className="hidden items-center gap-8 md:flex">
                    {nav.map((item) => (
                        <a key={item.id} href={item.href} className="text-sm font-medium text-muted-foreground transition-colors hover:text-foreground">
                            {item.label}
                        </a>
                    ))}
                </nav>
                <div className="hidden items-center gap-2 md:flex">
                    <InstallAppButton
                        render={({ onClick, label, icon }) => (
                            <Button type="button" variant="ghost" onClick={onClick}>
                                {icon}
                                {label}
                            </Button>
                        )}
                    />
                    <ThemeModeToggle />
                    <LandingCtaButtons ctas={ctas} size="default" />
                </div>
                <div className="flex items-center gap-1 md:hidden">
                    <ThemeModeToggle />
                    <Button type="button" variant="ghost" size="icon" aria-label={open ? "Fechar menu" : "Abrir menu"} aria-expanded={open} aria-controls="landing-mobile-menu" onClick={() => setOpen(!open)}>
                    {open ? <X aria-hidden className="h-5 w-5" /> : <Menu aria-hidden className="h-5 w-5" />}
                    </Button>
                </div>
            </div>
            <AnimatePresence initial={false}>
                {open && (
                    <motion.div
                        id="landing-mobile-menu"
                        key="menu"
                        initial={{ opacity: 0, height: 0 }}
                        animate={{ opacity: 1, height: "auto" }}
                        exit={{ opacity: 0, height: 0 }}
                        transition={{ duration: 0.2, ease: "easeOut" }}
                        className="overflow-hidden md:hidden"
                    >
                        {/* Cabe na altura útil da janela e rola: em tela baixa os botões continuam alcançáveis. */}
                        <div data-testid="landing-mobile-menu-body" className={cn(LANDING_CONTAINER_SAFE, "flex flex-col gap-6 overflow-y-auto overscroll-contain pb-6")} style={{ maxHeight: MOBILE_MENU_MAX_HEIGHT }}>
                            <nav aria-label="Seções" className="flex flex-col gap-1">
                                {nav.map((item) => (
                                    <a key={item.id} href={item.href} onClick={close} className="rounded-md px-2 py-2 text-base font-medium text-foreground hover:bg-muted">
                                        {item.label}
                                    </a>
                                ))}
                            </nav>
                            <div className="flex flex-col gap-3">
                                <LandingCtaButtons ctas={ctas} stack onNavigate={close} />
                                <InstallAppButton
                                    onSelect={close}
                                    render={({ onClick, label, icon }) => (
                                        <Button type="button" variant="ghost" className="w-full" onClick={onClick}>
                                            {icon}
                                            {label}
                                        </Button>
                                    )}
                                />
                            </div>
                        </div>
                    </motion.div>
                )}
            </AnimatePresence>
        </header>
    )
}
