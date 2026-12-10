"use client"

import { Check, Share, SquarePlus } from "lucide-react"
import { APP_NAME } from "@/lib/app"
import { Button } from "@/components/ui/button"
import { ResponsivePanel } from "@/components/ui/responsive-panel"

export const IOS_INSTALL_TITLE = `Instalar o ${APP_NAME} no iPhone`

export const IOS_INSTALL_STEPS = [
    { icon: Share, text: "Toque em Compartilhar na barra do Safari." },
    { icon: SquarePlus, text: "Escolha Adicionar à Tela de Início." },
    { icon: Check, text: "Toque em Adicionar." },
] as const

/** Passos do "Adicionar à Tela de Início" (o Safari não tem pedido de instalação que a página possa abrir). */
export function IosInstallSteps({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
    return (
        <ResponsivePanel
            open={open}
            onOpenChange={onOpenChange}
            title={IOS_INSTALL_TITLE}
            description={`O ${APP_NAME} abre pela Tela de Início em tela cheia, como um app.`}
            footer={
                <Button type="button" onClick={() => onOpenChange(false)}>
                    Entendi
                </Button>
            }
        >
            <ol className="flex flex-col gap-3" data-testid="ios-install-steps">
                {IOS_INSTALL_STEPS.map(({ icon: Icon, text }, index) => (
                    <li key={text} className="flex items-center gap-3">
                        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-primary/15 text-primary" aria-hidden>
                            <Icon className="h-4 w-4" />
                        </span>
                        <span className="text-sm text-foreground">
                            <span className="sr-only">{index + 1}. </span>
                            {text}
                        </span>
                    </li>
                ))}
            </ol>
        </ResponsivePanel>
    )
}
