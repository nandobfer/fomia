"use client"

import { useId } from "react"
import { Package, ReceiptText, type LucideIcon } from "lucide-react"
import { Collapse } from "@/components/motion/Collapse"
import { TextSwap } from "@/components/motion/PresenceSwap"
import type { PhotoRejection } from "@/components/ui/photo-picker"
import { PANTRY_MESSAGES, type PantryPhotoKind } from "../constants"
import { PhotoSourceMenu } from "./PhotoSourceMenu"

const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`

/** Resumo do rascunho no envio fechado: "Rascunho: 2 fotos · texto · 1 enviando"; `null` sem conteúdo. */
export function draftSummary({ photos, hasText, uploading }: { photos: number; hasText: boolean; uploading: number }): string | null {
    const parts = [photos > 0 ? plural(photos, "foto", "fotos") : null, hasText ? "texto" : null, uploading > 0 ? `${plural(uploading, "foto enviando", "fotos enviando")}` : null].filter(Boolean)
    return parts.length ? `Rascunho: ${parts.join(" · ")}` : null
}

/** Os dois botões do envio fechado, um por linha e na largura toda (FOM-12, dentro do modal). */
export const COMPOSER_PHOTO_ACTIONS_CLASS = "flex flex-col gap-2"

/** Os dois botões de foto do envio: rótulo, seção do envio expandido e o tipo da foto. */
export const PHOTO_ACTIONS = [
    { tipo: "embalagem", label: "Adicionar produto", section: "Produto", icon: Package },
    { tipo: "nota", label: "Enviar nota", section: "Nota fiscal", icon: ReceiptText },
] as const satisfies readonly { tipo: PantryPhotoKind; label: string; section: string; icon: LucideIcon }[]

interface ComposerCompactProps {
    summary: string | null
    disabled: boolean
    /** Tipo de foto que o envio aberto já tem: o outro botão fica desabilitado, com o aviso. */
    kind: PantryPhotoKind | null
    onAdd: (files: File[], tipo: PantryPhotoKind) => void
    onReject: (file: File, reason: PhotoRejection) => void
}

/**
 * Parte de baixo do envio fechado: "Adicionar produto" e "Enviar nota", um por linha na largura toda e com 44 px, cada um
 * com Galeria e Câmera, e o resumo do rascunho. Um envio é de um produto ou de uma nota: com fotos de um tipo, o outro
 * botão fica desabilitado e o aviso explica como trocar.
 */
export function ComposerCompact({ summary, disabled, kind, onAdd, onReject }: ComposerCompactProps) {
    const hintId = useId()
    return (
        <div className="flex flex-col gap-2">
            <div className={COMPOSER_PHOTO_ACTIONS_CLASS} data-testid="composer-photo-actions">
                {PHOTO_ACTIONS.map(({ tipo, label, section, icon: Icon }) => {
                    const blocked = kind !== null && kind !== tipo
                    return <PhotoSourceMenu key={tipo} label={label} section={section} icon={<Icon className="h-4 w-4" aria-hidden />} disabled={disabled || blocked} describedBy={blocked ? hintId : undefined} onAdd={(files) => onAdd(files, tipo)} onReject={onReject} />
                })}
            </div>
            <Collapse show={kind !== null} className="-mt-2 pt-2">
                <p id={hintId} className="text-xs text-muted-foreground">
                    {PANTRY_MESSAGES.kindMismatch}
                </p>
            </Collapse>
            <Collapse show={summary !== null} className="-mt-2 pt-2">
                <p className="text-xs text-muted-foreground">
                    <TextSwap value={summary ?? ""} />
                </p>
            </Collapse>
        </div>
    )
}
