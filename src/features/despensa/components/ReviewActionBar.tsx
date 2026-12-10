"use client"

import type { Ref } from "react"
import { Collapse } from "@/components/motion/Collapse"
import { Button } from "@/components/ui/button"
import { CONTENT_BLEED_X } from "@/features/layout/content-padding"
import { cn } from "@/lib/utils"

interface ReviewActionBarProps {
    ready: boolean
    busy: boolean
    saving: boolean
    /** Há itens e algum está incompleto. */
    pendingIssues: boolean
    /** Outra pendência que bloqueia o salvar (ex.: marcar o produto escaneado). */
    pendingMessage?: string
    /** Texto do botão de salvar (padrão "Salvar na despensa"; escaneador: "Adicionar"). */
    saveLabel?: string
    /** Classe da barra (padrão: presa à base da área que rola da página). */
    className?: string
    onCancel: () => void
    onSave: () => void
    /** Elemento que treme quando salvar falha (`useShake`). */
    shakeRef?: Ref<HTMLDivElement>
}

/**
 * Barra presa à base da área que rola (`sticky`): fica depois do último cartão, então nunca o cobre. A área segura do
 * aparelho já está no padding da casca (`SAFE_AREA_PADDING` do `AppShell`), por isso não é somada de novo aqui.
 * `-mb-6` encosta a barra na base, por cima do `py-6` do conteúdo. `mt-auto` a empurra para a base quando a lista é
 * curta (a conferência preenche a altura da área que rola).
 */
export const REVIEW_ACTION_BAR_CLASS = cn("sticky bottom-0 z-10 -mb-6 mt-auto border-t bg-background/95 py-3 backdrop-blur supports-[backdrop-filter]:bg-background/80", CONTENT_BLEED_X)

/**
 * Dentro de um painel (`ResponsivePanel`, escaneador): encosta na base do corpo do painel, que rola (anula o `px-4 py-4
 * md:px-6` do corpo). A área segura já vem do próprio painel.
 */
export const REVIEW_ACTION_BAR_PANEL_CLASS = "sticky bottom-0 z-10 -mx-4 -mb-4 mt-auto border-t bg-background/95 px-4 py-3 backdrop-blur supports-[backdrop-filter]:bg-background/80 md:-mx-6 md:px-6"

export function ReviewActionBar({ ready, busy, saving, pendingIssues, pendingMessage, saveLabel = "Salvar na despensa", className, onCancel, onSave, shakeRef }: ReviewActionBarProps) {
    const message = pendingIssues ? "Complete os itens destacados para salvar." : (pendingMessage ?? null)
    return (
        <div className={className ?? REVIEW_ACTION_BAR_CLASS} data-testid="review-action-bar">
            <Collapse show={Boolean(message)}>
                <p className="mb-2 text-center text-xs text-destructive sm:text-right">{message}</p>
            </Collapse>
            <div ref={shakeRef} className="flex gap-2 sm:justify-end" data-testid="review-actions">
                <Button type="button" variant="outline" className="h-11 flex-1 sm:flex-none md:h-9" disabled={busy} onClick={onCancel}>
                    Cancelar
                </Button>
                <Button type="button" className="h-11 flex-[2] sm:flex-none md:h-9" disabled={!ready || busy} onClick={onSave}>
                    {saving ? "Salvando…" : saveLabel}
                </Button>
            </div>
        </div>
    )
}
