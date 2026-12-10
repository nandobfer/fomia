"use client"

import { useLayoutEffect, useRef, type ReactNode, type RefObject } from "react"
import * as DialogPrimitive from "@radix-ui/react-dialog"
import { X } from "lucide-react"
import { cn } from "@/lib/utils"
import { usePortalContainer } from "@/components/ui/portal-container"

/**
 * Painel responsivo (mobile first) sobre o Radix Dialog. No celular abre de baixo (`sheet`, até 85% da altura) ou em
 * tela cheia (`fullscreen`); a partir de `md` vira janela central. A troca é só por classes responsivas (sem medir a
 * tela em JS): nada diverge na hidratação nem depende de medida tardia. Cabeçalho e rodapé ficam sempre visíveis; só o
 * corpo rola. O botão de fechar tem 44 px.
 */

export type ResponsivePanelMobile = "sheet" | "fullscreen"

const BASE_CLASS =
    "fixed z-50 flex flex-col bg-background shadow-lg outline-none duration-200 data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=open]:fade-in-0 data-[state=closed]:fade-out-0 motion-reduce:animate-none"

/** Celular: posição, altura e área segura de cada modo. */
export const RESPONSIVE_PANEL_MOBILE_CLASS: Record<ResponsivePanelMobile, string> = {
    sheet: "inset-x-0 bottom-0 max-h-[85dvh] rounded-t-xl border-t pb-[env(safe-area-inset-bottom)] data-[state=open]:slide-in-from-bottom data-[state=closed]:slide-out-to-bottom",
    fullscreen: "inset-0 pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] data-[state=open]:slide-in-from-bottom-4",
}

/** A partir de `md`: janela central com altura limitada (o rodapé nunca sai da tela). */
export const RESPONSIVE_PANEL_DESKTOP_CLASS =
    "md:inset-auto md:left-1/2 md:top-1/2 md:max-h-[85dvh] md:w-full md:max-w-lg md:-translate-x-1/2 md:-translate-y-1/2 md:rounded-lg md:border md:pt-0 md:pb-0 md:data-[state=open]:slide-in-from-bottom-0 md:data-[state=open]:zoom-in-95 md:data-[state=closed]:slide-out-to-bottom-0 md:data-[state=closed]:zoom-out-95"

/** Botão de fechar: alvo de toque de 44 px. */
export const RESPONSIVE_PANEL_CLOSE_CLASS = "h-11 w-11"

interface ResponsivePanelProps {
    open: boolean
    onOpenChange: (open: boolean) => void
    title: ReactNode
    description?: ReactNode
    /** Modo no celular (a partir de `md` é sempre janela). */
    mobile?: ResponsivePanelMobile
    /** Rodapé fixo (ações). */
    footer?: ReactNode
    /** Classes extras do painel (ex.: `md:max-w-2xl`). */
    className?: string
    closeLabel?: string
    /**
     * Onde o foco vai ao fechar quando o controle que abriu o painel não existe mais (ex.: o item foi removido). Sem o
     * controle e sem este alvo, o foco fica onde o navegador deixar.
     */
    returnFocusFallback?: RefObject<HTMLElement | null>
    children: ReactNode
}

/**
 * O painel é aberto por estado (sem `Dialog.Trigger`), então o Radix não sabe a quem devolver o foco. Guarda o elemento
 * focado no momento da abertura (efeito de layout: roda antes do foco automático do Radix, que é um efeito comum) e o
 * devolve ao fechar, seja pela ação principal, pelo "Fechar", por Esc ou por clique fora.
 */
function useReturnFocus(open: boolean, fallback: RefObject<HTMLElement | null> | undefined) {
    const opener = useRef<HTMLElement | null>(null)
    useLayoutEffect(() => {
        if (!open) return
        const active = document.activeElement
        opener.current = active instanceof HTMLElement && active !== document.body ? active : null
    }, [open])
    return (event: Event) => {
        event.preventDefault()
        const target = opener.current?.isConnected ? opener.current : (fallback?.current ?? null)
        opener.current = null
        target?.focus({ preventScroll: false })
    }
}

export function ResponsivePanel({ open, onOpenChange, title, description, mobile = "sheet", footer, className, closeLabel = "Fechar", returnFocusFallback, children }: ResponsivePanelProps) {
    const container = usePortalContainer()
    const onCloseAutoFocus = useReturnFocus(open, returnFocusFallback)
    return (
        <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
            <DialogPrimitive.Portal container={container}>
                <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-black/80 data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 motion-reduce:animate-none" />
                <DialogPrimitive.Content
                    className={cn(BASE_CLASS, RESPONSIVE_PANEL_MOBILE_CLASS[mobile], RESPONSIVE_PANEL_DESKTOP_CLASS, className)}
                    data-mobile={mobile}
                    onCloseAutoFocus={onCloseAutoFocus}
                    {...(description ? {} : { "aria-describedby": undefined })}
                >
                    <div className="flex shrink-0 items-start gap-2 border-b px-4 py-2 md:px-6">
                        <div className="min-w-0 flex-1 py-2">
                            <DialogPrimitive.Title className="truncate text-lg font-semibold text-foreground">{title}</DialogPrimitive.Title>
                            {description && <DialogPrimitive.Description className="text-sm text-muted-foreground">{description}</DialogPrimitive.Description>}
                        </div>
                        <DialogPrimitive.Close
                            className={cn(
                                "-mr-2 flex shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                                RESPONSIVE_PANEL_CLOSE_CLASS,
                            )}
                            aria-label={closeLabel}
                        >
                            <X className="h-5 w-5" aria-hidden />
                        </DialogPrimitive.Close>
                    </div>
                    <div className="min-h-0 min-w-0 flex-1 overflow-y-auto overscroll-contain px-4 py-4 md:px-6">{children}</div>
                    {footer && <div className="flex shrink-0 flex-col-reverse gap-2 border-t px-4 py-3 sm:flex-row sm:justify-end md:px-6">{footer}</div>}
                </DialogPrimitive.Content>
            </DialogPrimitive.Portal>
        </DialogPrimitive.Root>
    )
}
